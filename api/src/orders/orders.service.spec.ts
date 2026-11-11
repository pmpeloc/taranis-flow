import { BadRequestException } from '@nestjs/common';
import { dataClient } from '../common/supabase';
import { buildCnpj } from './cnpj';
import { OrdersService } from './orders.service';

jest.mock('../common/supabase');

const clientRow = {
  id: 'c1',
  cnpj: buildCnpj('112223330001'),
  state_registration: '123456789',
  region: 'Sur',
  is_capital: true,
  cnpj_age_years: 5,
};
const productRow = { id: 'p1', unit_price: 1000 };
const seller = { id: 'u1', role: 'seller' as const, name: 'Vendedora' };

// Base falsa: cada cadena se resuelve por "tabla.operación" y registra las llamadas.
function fakeDb(results: Record<string, unknown>) {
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
                resolve({ data: results[`${table}.${kind}`] ?? null, error: null });
            return (...args: unknown[]) => {
              if (['insert', 'update'].includes(prop)) {
                kind = prop;
                calls.push({ table, kind: prop, args });
              }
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

describe('OrdersService.submit', () => {
  const epoch = { current: jest.fn().mockResolvedValue(1) };
  const audit = { record: jest.fn().mockResolvedValue(undefined), list: jest.fn() };
  const credit = { evaluate: jest.fn().mockResolvedValue({ status: 'manager_review' }) };
  const service = () => new OrdersService(epoch as any, audit as any, credit as any);
  const input = (unitPrice: number) => ({
    clientId: 'c1',
    items: [{ productId: 'p1', qty: 2, unitPrice }],
    paymentTerms: '30' as const,
    source: 'form' as const,
  });
  const db = () => ({
    'clients.select': clientRow,
    'products.select': [productRow],
    'orders.select': [{ number: 'PED-00007' }],
    'orders.insert': { id: 'o1' },
  });

  beforeEach(() => {
    audit.record.mockClear();
    credit.evaluate.mockClear();
  });

  it('precio fuera de tabla: queda en pending_price_approval y no evalúa crédito', async () => {
    const calls = fakeDb(db());
    const r = await service().submit(input(900), seller);
    expect(r).toEqual({ id: 'o1', status: 'pending_price_approval' });
    expect(credit.evaluate).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith('Vendedora', 'order_submitted', 'order', 'o1', expect.anything());
    const order = calls.find((c) => c.table === 'orders' && c.kind === 'insert')!;
    expect(order.args[0]).toMatchObject({ number: 'PED-00008', total: 1800, seller_id: 'u1' });
    expect(calls.some((c) => c.table === 'stage_events' && (c.args[0] as any).stage === 'capture')).toBe(true);
  });

  it('precio de tabla: llama a CreditService.evaluate y devuelve su estado', async () => {
    fakeDb(db());
    const r = await service().submit(input(1000), seller);
    expect(credit.evaluate).toHaveBeenCalledWith('o1');
    expect(r).toEqual({ id: 'o1', status: 'manager_review' });
  });

  it('pedido inválido: 400 con errores por campo y sin crear nada', async () => {
    const calls = fakeDb({ ...db(), 'clients.select': { ...clientRow, state_registration: '' } });
    await expect(service().submit(input(1000), seller)).rejects.toBeInstanceOf(BadRequestException);
    expect(calls.length).toBe(0);
    expect(credit.evaluate).not.toHaveBeenCalled();
  });
});
