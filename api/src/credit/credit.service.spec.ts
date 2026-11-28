import { dataClient } from '../common/supabase';
import { DEFAULT_THRESHOLDS } from '../governance/rules';
import { CreditService } from './credit.service';

jest.mock('../common/supabase');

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

const order = (total: number, client: { score: number; cnpj_age_years: number; open_debt: number }) => ({
  id: 'o1',
  total,
  created_at: '2026-11-27T12:00:00.000Z',
  client,
});
const solid = { score: 920, cnpj_age_years: 12, open_debt: 0 };

describe('CreditService.evaluate', () => {
  const epoch = { current: jest.fn().mockResolvedValue(1) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const governance = {
    activeRules: jest.fn().mockResolvedValue({ version: 1, thresholds: DEFAULT_THRESHOLDS }),
    isEnabled: jest.fn().mockResolvedValue(true),
  };
  // Al facturar, el pedido tiene que estar ya en `approved` (la factura lo exige).
  const fulfillment = { invoice: jest.fn() };
  const service = () => new CreditService(epoch as any, audit as any, governance as any, fulfillment as any);

  beforeEach(() => {
    fulfillment.invoice.mockReset();
    governance.isEnabled.mockResolvedValue(true);
  });

  it('aprobado por el motor: el pedido pasa a approved ANTES de facturar (bug real: quedaba en analyst_review)', async () => {
    const calls = fakeDb({ 'orders.select': order(2700, solid) });
    let statusWhenInvoicing: unknown = null;
    fulfillment.invoice.mockImplementation(() => {
      const upd = calls.filter((c) => c.table === 'orders' && c.kind === 'update').pop();
      statusWhenInvoicing = (upd?.args[0] as { status?: string } | undefined)?.status ?? null;
    });
    const r = await service().evaluate('o1');
    expect(r).toEqual({ status: 'approved' });
    expect(statusWhenInvoicing).toBe('approved');
    expect(fulfillment.invoice).toHaveBeenCalledWith('o1');
    // Sin etapa de aprobación humana.
    const stages = calls.filter((c) => c.table === 'stage_events' && c.kind === 'insert').map((c) => (c.args[0] as any).stage);
    expect(stages).toEqual(['credit']);
  });

  it('derivado al gerente: queda en manager_review con etapa humana abierta y sin facturar', async () => {
    const calls = fakeDb({ 'orders.select': order(168000, solid) });
    const r = await service().evaluate('o1');
    expect(r).toEqual({ status: 'manager_review' });
    const upd = calls.find((c) => c.table === 'orders' && c.kind === 'update');
    expect((upd?.args[0] as any).status).toBe('manager_review');
    expect(fulfillment.invoice).not.toHaveBeenCalled();
  });

  it('motor apagado: hasta un pedido chico va al gerente', async () => {
    governance.isEnabled.mockResolvedValue(false);
    const calls = fakeDb({ 'orders.select': order(2700, solid) });
    const r = await service().evaluate('o1');
    expect(r).toEqual({ status: 'manager_review' });
    expect(fulfillment.invoice).not.toHaveBeenCalled();
    expect(calls.some((c) => c.table === 'orders' && c.kind === 'update')).toBe(true);
  });
});
