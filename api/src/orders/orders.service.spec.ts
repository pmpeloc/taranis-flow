import { BadRequestException, ConflictException, InternalServerErrorException, NotFoundException } from '@nestjs/common';
import { dataClient } from '../common/supabase';
import { buildCnpj } from './cnpj';
import { OrdersService } from './orders.service';

jest.mock('../common/supabase');

const CID = '11111111-1111-4111-8111-111111111111';
const PID = '22222222-2222-4222-8222-222222222222';
const clientRow = {
  id: CID,
  cnpj: buildCnpj('112223330001'),
  state_registration: '123456789',
  region: 'Sur',
  is_capital: true,
  cnpj_age_years: 5,
};
const productRow = { id: PID, unit_price: 1000 };
const seller = { id: 'u1', role: 'seller' as const, name: 'Vendedora' };
const otherSeller = { id: 'u2', role: 'seller' as const, name: 'Otro' };
const analyst = { id: 'u3', role: 'analyst' as const, name: 'Analista' };

// Base falsa: cada cadena se resuelve por "tabla.operación". `errors` entrega, en orden,
// un error por cada llamada a esa clave (null = sin error). Registra insert/update/delete/eq.
function fakeDb(
  results: Record<string, unknown>,
  errors: Record<string, ({ code?: string; message: string } | null)[]> = {},
) {
  const calls: { table: string; kind: string; args: unknown[] }[] = [];
  const client = {
    from: (table: string) => {
      let kind = 'select';
      const builder: any = new Proxy(
        {},
        {
          get: (_t, prop: string) => {
            if (prop === 'then')
              return (resolve: (v: unknown) => void) =>
                resolve({
                  data: results[`${table}.${kind}`] ?? null,
                  error: errors[`${table}.${kind}`]?.shift() ?? null,
                });
            return (...args: unknown[]) => {
              if (['insert', 'update', 'delete'].includes(prop)) kind = prop;
              calls.push({ table, kind: prop, args });
              return builder;
            };
          },
        },
      );
      return builder;
    },
  };
  (dataClient as jest.Mock).mockReturnValue(client);
  return calls;
}

const epoch = { current: jest.fn().mockResolvedValue(1) };
const audit = { record: jest.fn().mockResolvedValue(undefined), list: jest.fn().mockResolvedValue([]) };
const credit = { evaluateOrEscalate: jest.fn().mockResolvedValue({ status: 'manager_review' }) };
const service = () => new OrdersService(epoch as any, audit as any, credit as any);

describe('OrdersService.submit', () => {
  const input = (unitPrice: number): any => ({
    clientId: CID,
    items: [{ productId: PID, qty: 2, unitPrice }],
    paymentTerms: '30',
    source: 'form',
  });
  const db = () => ({
    'clients.select': clientRow,
    'products.select': [productRow],
    'orders.select': [{ number: 'PED-00007' }, { number: 'PED-00010' }, { number: 'PED-00009' }],
    'orders.insert': { id: 'o1' },
  });

  beforeEach(() => {
    audit.record.mockClear();
    credit.evaluateOrEscalate.mockReset().mockResolvedValue({ status: 'manager_review' });
  });

  it('precio fuera de tabla: queda en pending_price_approval y no evalúa crédito', async () => {
    const calls = fakeDb(db());
    const r = await service().submit(input(900), seller);
    expect(r).toEqual({ id: 'o1', status: 'pending_price_approval' });
    expect(credit.evaluateOrEscalate).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith('Vendedora', 'order_submitted', 'order', 'o1', expect.anything());
    const order = calls.find((c) => c.table === 'orders' && c.kind === 'insert')!;
    // El máximo numérico es 10, no el último en orden de lista.
    expect(order.args[0]).toMatchObject({ number: 'PED-00011', total: 1800, seller_id: 'u1' });
    expect(calls.some((c) => c.table === 'stage_events' && (c.args[0] as any).stage === 'capture')).toBe(true);
  });

  it('precio de tabla: llama a CreditService.evaluate y devuelve su estado', async () => {
    fakeDb(db());
    const r = await service().submit(input(1000), seller);
    expect(credit.evaluateOrEscalate).toHaveBeenCalledWith('o1');
    expect(r).toEqual({ id: 'o1', status: 'manager_review' });
  });

  it('pedido desde PDF: audita fields_confirmed con los campos confirmados', async () => {
    fakeDb(db());
    await service().submit({ ...input(1000), source: 'pdf', confirmedFields: ['items.0.code'] }, seller);
    expect(audit.record).toHaveBeenCalledWith('Vendedora', 'fields_confirmed', 'order', 'o1', {
      confirmed: ['items.0.code'],
    });
  });

  it('pedido por formulario: no audita fields_confirmed', async () => {
    fakeDb(db());
    await service().submit(input(1000), seller);
    expect(audit.record).not.toHaveBeenCalledWith(expect.anything(), 'fields_confirmed', ...Array(3).fill(expect.anything()));
  });

  it('pedido inválido: 400 con errores por campo y sin crear nada', async () => {
    const calls = fakeDb({ ...db(), 'clients.select': { ...clientRow, state_registration: '' } });
    await expect(service().submit(input(1000), seller)).rejects.toBeInstanceOf(BadRequestException);
    expect(calls.some((c) => c.kind === 'insert')).toBe(false);
    expect(credit.evaluateOrEscalate).not.toHaveBeenCalled();
  });

  it('el número más alto lo calcula la base (ordenado y con límite 1), no un recorrido de la tabla', async () => {
    // Bug real en producción: con más de 1.000 pedidos, PostgREST devuelve solo 1.000 filas y el
    // máximo calculado en memoria chocaba con números ya usados.
    const calls = fakeDb(db());
    await service().submit(input(900), seller);
    const orderCall = calls.find((c) => c.table === 'orders' && c.kind === 'order');
    expect(orderCall?.args).toEqual(['number', { ascending: false }]);
    expect(calls.find((c) => c.table === 'orders' && c.kind === 'limit')?.args).toEqual([1]);
  });

  it('número duplicado (23505): reintenta con número + 1', async () => {
    const calls = fakeDb(db(), { 'orders.insert': [{ code: '23505', message: 'duplicate' }] });
    const r = await service().submit(input(1000), seller);
    expect(r.id).toBe('o1');
    const numbers = calls
      .filter((c) => c.table === 'orders' && c.kind === 'insert')
      .map((c) => (c.args[0] as any).number);
    expect(numbers).toEqual(['PED-00011', 'PED-00012']);
  });

  it('número duplicado 3 veces: 409', async () => {
    const dup = { code: '23505', message: 'duplicate' };
    fakeDb(db(), { 'orders.insert': [dup, dup, dup] });
    await expect(service().submit(input(1000), seller)).rejects.toBeInstanceOf(ConflictException);
  });

  describe('forma del cuerpo malformada: 400 por campo, sin consultar la base', () => {
    const cases: [string, any, string][] = [
      ['falta items', { ...input(1000), items: undefined }, 'items'],
      ['unitPrice string', { ...input(1000), items: [{ productId: PID, qty: 1, unitPrice: '1000' }] }, 'items.0.unitPrice'],
      ['paymentTerms inválido', { ...input(1000), paymentTerms: 'xyz' }, 'paymentTerms'],
      ['qty NaN', { ...input(1000), items: [{ productId: PID, qty: NaN, unitPrice: 1 }] }, 'items.0.qty'],
      ['clientId no UUID', { ...input(1000), clientId: 'abc' }, 'clientId'],
    ];
    it.each(cases)('%s', async (_n, body, field) => {
      (dataClient as jest.Mock).mockClear();
      fakeDb(db());
      (dataClient as jest.Mock).mockClear();
      const err: any = await service().submit(body, seller).catch((e) => e);
      expect(err).toBeInstanceOf(BadRequestException);
      expect(err.getResponse().errors.map((e: any) => e.field)).toContain(field);
      expect(dataClient).not.toHaveBeenCalled();
    });
  });

  it('falla el insert de items: borra la orden y responde 500', async () => {
    const calls = fakeDb(db(), { 'order_items.insert': [{ message: 'boom' }] });
    await expect(service().submit(input(1000), seller)).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(calls.some((c) => c.table === 'orders' && c.kind === 'delete')).toBe(true);
    expect(credit.evaluateOrEscalate).not.toHaveBeenCalled();
  });

  it('falla el stage capture: borra la orden y responde 500', async () => {
    const calls = fakeDb(db(), { 'stage_events.insert': [{ message: 'boom' }] });
    await expect(service().submit(input(1000), seller)).rejects.toBeInstanceOf(InternalServerErrorException);
    expect(calls.some((c) => c.table === 'orders' && c.kind === 'delete')).toBe(true);
  });
});

describe('OrdersService.list / detail (acceso por vendedor)', () => {
  const order = { id: 'o1', seller_id: 'u1', status: 'manager_review' };

  it('list de vendedor filtra por seller_id; otros roles no', async () => {
    let calls = fakeDb({ 'orders.select': [order] });
    await service().list(seller);
    expect(calls.some((c) => c.kind === 'eq' && c.args[0] === 'seller_id' && c.args[1] === 'u1')).toBe(true);
    expect(calls.some((c) => c.kind === 'eq' && c.args[0] === 'simulated' && c.args[1] === false)).toBe(true);
    calls = fakeDb({ 'orders.select': [order] });
    await service().list(analyst);
    expect(calls.some((c) => c.args[0] === 'seller_id')).toBe(false);
  });

  it('detail de un pedido ajeno: 404 para otro vendedor', async () => {
    fakeDb({ 'orders.select': order });
    await expect(service().detail('o1', otherSeller)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('detail del dueño y de un analista devuelve orden, timeline y auditoría', async () => {
    fakeDb({ 'orders.select': order, 'stage_events.select': [{ stage: 'capture' }] });
    const d = await service().detail('o1', seller);
    expect(d.order).toBe(order);
    expect(d.timeline).toEqual([{ stage: 'capture' }]);
    expect(audit.list).toHaveBeenCalledWith('o1');
    await expect(service().detail('o1', analyst)).resolves.toBeDefined();
  });

  it('detail de un pedido inexistente: 404', async () => {
    fakeDb({});
    await expect(service().detail('nope', seller)).rejects.toBeInstanceOf(NotFoundException);
  });
});
