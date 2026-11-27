import { ConflictException, ForbiddenException } from '@nestjs/common';
import { dataClient } from '../common/supabase';
import { FulfillmentService } from './fulfillment.service';

jest.mock('../common/supabase');

const warehouse = { id: 'w1', role: 'warehouse' as const, name: 'Walter' };
const seller = { id: 's1', role: 'seller' as const, name: 'Vera' };

// Base falsa por "tabla.operación"; los resultados son colas (una entrada por llamada).
function fakeDb(results: Record<string, unknown[]>) {
  const calls: { table: string; kind: string; args: unknown[] }[] = [];
  (dataClient as jest.Mock).mockReturnValue({
    from: (table: string) => {
      let kind = 'select';
      const b: any = new Proxy(
        {},
        {
          get: (_t, prop: string) => {
            if (prop === 'then')
              return (resolve: (v: unknown) => void) => {
                const q = results[`${table}.${kind}`];
                const v: any = q && q.length > 1 ? q.shift() : (q?.[0] ?? null);
                if (v && v.__error) resolve({ data: null, error: v.__error });
                else resolve({ data: v, error: null });
              };
            return (...args: unknown[]) => {
              if (['insert', 'update', 'delete'].includes(prop)) kind = prop;
              calls.push({ table, kind: prop, args });
              return b;
            };
          },
        },
      );
      return b;
    },
  });
  return calls;
}

const epoch = { current: jest.fn().mockResolvedValue(1) };
const audit = { record: jest.fn().mockResolvedValue(undefined) };
const service = () => new FulfillmentService(epoch as any, audit as any);
const fail = (message: string, code?: string) => ({ __error: { message, code } });
const inserts = (calls: any[], table: string) =>
  calls.filter((c) => c.table === table && c.kind === 'insert');

beforeEach(() => audit.record.mockClear());

const approvedOrder = {
  id: 'o1',
  number: 'PED-00001',
  status: 'approved',
  total: 1000,
  payment_terms: '30/60/90',
  freight_mode: 'cif',
};

describe('FulfillmentService.invoice', () => {
  it('desde approved: crea factura, 3 boletos, orden de despacho y etapas, y audita', async () => {
    const calls = fakeDb({
      'orders.select': [approvedOrder],
      'orders.update': [[{ id: 'o1' }]],
      'invoices.select': [[{ number: 'FAT-00007' }]],
      'invoices.insert': [{ id: 'inv1' }],
    });
    await service().invoice('o1');
    const inv: any = inserts(calls, 'invoices')[0].args[0];
    expect(inv.number).toBe('FAT-00008');
    // El máximo lo calcula la base: con más de 1.000 facturas, leer la tabla entera trae solo 1.000.
    expect(calls.find((c) => c.table === 'invoices' && c.kind === 'order')?.args).toEqual(['number', { ascending: false }]);
    expect(calls.find((c) => c.table === 'invoices' && c.kind === 'limit')?.args).toEqual([1]);
    expect((inserts(calls, 'boletos')[0].args[0] as any[]).map((b) => b.number)).toEqual([
      'BOL-00008-1',
      'BOL-00008-2',
      'BOL-00008-3',
    ]);
    expect((inserts(calls, 'dispatch_orders')[0].args[0] as any).freight_mode).toBe('cif');
    expect((inserts(calls, 'stage_events')[0].args[0] as any[]).map((s) => s.stage)).toEqual([
      'billing',
      'dispatch',
    ]);
    expect(audit.record).toHaveBeenCalledWith('sistema', 'invoice_created', 'order', 'o1', expect.anything());
  });

  it('es idempotente: si el pedido ya no está approved no crea nada', async () => {
    const calls = fakeDb({ 'orders.select': [{ ...approvedOrder, status: 'invoiced' }] });
    await service().invoice('o1');
    expect(calls.some((c) => c.kind === 'insert' || c.kind === 'update')).toBe(false);
  });

  it('es idempotente ante carrera: la transición condicional sin filas no crea nada', async () => {
    const calls = fakeDb({ 'orders.select': [approvedOrder], 'orders.update': [[]] });
    await service().invoice('o1');
    expect(inserts(calls, 'invoices')).toHaveLength(0);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('tarjeta: factura sin boletos', async () => {
    const calls = fakeDb({
      'orders.select': [{ ...approvedOrder, payment_terms: 'card' }],
      'orders.update': [[{ id: 'o1' }]],
      'invoices.select': [[]],
      'invoices.insert': [{ id: 'inv1' }],
    });
    await service().invoice('o1');
    expect(inserts(calls, 'boletos')).toHaveLength(0);
    expect(inserts(calls, 'dispatch_orders')).toHaveLength(1);
  });
});

describe('FulfillmentService.dispatch', () => {
  it('un rol que no es depósito -> 403 sin tocar la base', async () => {
    const calls = fakeDb({});
    await expect(service().dispatch('o1', seller)).rejects.toBeInstanceOf(ForbiddenException);
    expect(calls).toHaveLength(0);
  });

  it('solo desde invoiced: otro estado -> 409', async () => {
    const calls = fakeDb({ 'orders.select': [{ id: 'o1', status: 'dispatched' }] });
    await expect(service().dispatch('o1', warehouse)).rejects.toBeInstanceOf(ConflictException);
    expect(calls.some((c) => c.kind === 'update')).toBe(false);
  });

  it('carrera: la transición condicional sin filas -> 409', async () => {
    fakeDb({
      'orders.select': [{ id: 'o1', status: 'invoiced' }],
      'dispatch_orders.update': [[]],
    });
    await expect(service().dispatch('o1', warehouse)).rejects.toBeInstanceOf(ConflictException);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('desde invoiced: despacha, cierra la etapa y audita', async () => {
    const calls = fakeDb({
      'orders.select': [{ id: 'o1', status: 'invoiced' }],
      'dispatch_orders.update': [[{ order_id: 'o1' }]],
      'orders.update': [[{ id: 'o1' }]],
    });
    await expect(service().dispatch('o1', warehouse)).resolves.toEqual({ id: 'o1', status: 'dispatched' });
    expect(calls.some((c) => c.table === 'dispatch_orders' && c.kind === 'update')).toBe(true);
    expect(audit.record).toHaveBeenCalledWith('Walter', 'dispatched', 'order', 'o1', {});
  });

  it('falla el paso final: revierte el claim (dispatched_at=null) y relanza', async () => {
    const calls = fakeDb({
      'orders.select': [{ id: 'o1', status: 'invoiced' }],
      'dispatch_orders.update': [[{ order_id: 'o1' }]],
      'orders.update': [fail('caída')],
    });
    await expect(service().dispatch('o1', warehouse)).rejects.toThrow('caída');
    const updates = calls.filter((c) => c.table === 'dispatch_orders' && c.kind === 'update');
    expect(updates.map((c) => c.args[0])).toEqual([
      { dispatched_at: expect.any(String) },
      { dispatched_at: null },
    ]);
    expect(audit.record).not.toHaveBeenCalled();
  });
});

describe('FulfillmentService.invoice: reintentos y compensación', () => {
  it('23505 en el insert de la factura: reintenta con número+1', async () => {
    const calls = fakeDb({
      'orders.select': [approvedOrder],
      'orders.update': [[{ id: 'o1' }]],
      'invoices.select': [[{ number: 'FAT-00007' }], [{ number: 'FAT-00007' }, { number: 'FAT-00008' }]],
      'invoices.insert': [fail('dup', '23505'), { id: 'inv1' }],
    });
    await service().invoice('o1');
    expect(inserts(calls, 'invoices').map((c) => (c.args[0] as any).number)).toEqual(['FAT-00008', 'FAT-00009']);
    expect(inserts(calls, 'dispatch_orders')).toHaveLength(1);
  });

  it('23505 en los boletos tras insertar la factura: borra lo insertado y reintenta', async () => {
    const calls = fakeDb({
      'orders.select': [approvedOrder],
      'orders.update': [[{ id: 'o1' }]],
      'invoices.select': [[]],
      'invoices.insert': [{ id: 'inv1' }],
      'boletos.insert': [fail('dup', '23505'), null],
    });
    await service().invoice('o1');
    expect(calls.filter((c) => c.table === 'boletos' && c.kind === 'delete')).toHaveLength(1);
    expect(calls.filter((c) => c.table === 'invoices' && c.kind === 'delete')).toHaveLength(1);
    expect(inserts(calls, 'invoices')).toHaveLength(2);
  });

  it('3 colisiones seguidas -> 409 y el pedido vuelve a approved', async () => {
    const calls = fakeDb({
      'orders.select': [approvedOrder],
      'orders.update': [[{ id: 'o1' }]],
      'invoices.select': [[]],
      'invoices.insert': [fail('dup', '23505')],
    });
    await expect(service().invoice('o1')).rejects.toBeInstanceOf(ConflictException);
    expect(inserts(calls, 'invoices')).toHaveLength(3);
    const upd = calls.filter((c) => c.table === 'orders' && c.kind === 'update').map((c) => c.args[0]);
    expect(upd).toEqual([{ status: 'invoiced' }, { status: 'approved' }]);
  });

  it.each(['boletos.insert', 'dispatch_orders.insert'])(
    'falla %s: borra la factura y deja el pedido en approved; el reintento sí factura',
    async (key) => {
      const calls = fakeDb({
        'orders.select': [approvedOrder],
        'orders.update': [[{ id: 'o1' }]],
        'invoices.select': [[]],
        'invoices.insert': [{ id: 'inv1' }],
        [key]: [fail('caída')],
      });
      await expect(service().invoice('o1')).rejects.toThrow('caída');
      expect(calls.filter((c) => c.table === 'boletos' && c.kind === 'delete')).toHaveLength(1);
      expect(calls.filter((c) => c.table === 'invoices' && c.kind === 'delete')).toHaveLength(1);
      expect(calls.filter((c) => c.table === 'dispatch_orders' && c.kind === 'delete')).toHaveLength(1);
      const upd = calls.filter((c) => c.table === 'orders' && c.kind === 'update').map((c) => c.args[0]);
      expect(upd[upd.length - 1]).toEqual({ status: 'approved' });

      // Segunda llamada (el fallo ya no ocurre): factura normalmente.
      const calls2 = fakeDb({
        'orders.select': [approvedOrder],
        'orders.update': [[{ id: 'o1' }]],
        'invoices.select': [[]],
        'invoices.insert': [{ id: 'inv2' }],
      });
      await service().invoice('o1');
      expect(inserts(calls2, 'invoices')).toHaveLength(1);
      expect(inserts(calls2, 'dispatch_orders')).toHaveLength(1);
    },
  );

  it('si la compensación falla, relanza el error original', async () => {
    fakeDb({
      'orders.select': [approvedOrder],
      'orders.update': [[{ id: 'o1' }]],
      'invoices.select': [[]],
      'invoices.insert': [{ id: 'inv1' }],
      'boletos.insert': [fail('original')],
      'boletos.delete': [fail('limpieza')],
    });
    await expect(service().invoice('o1')).rejects.toThrow('original');
  });
});
