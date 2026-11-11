import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { CreditService } from '../credit/credit.service';
import { dataClient } from '../common/supabase';
import { DEFAULT_THRESHOLDS } from '../governance/rules';
import { ApprovalsService } from './approvals.service';

jest.mock('../common/supabase');

const analyst = { id: 'u1', role: 'analyst' as const, name: 'Ana' };
const manager = { id: 'u2', role: 'manager' as const, name: 'Gerardo' };

// Base falsa por "tabla.operación"; registra las llamadas.
function fakeDb(results: Record<string, unknown>) {
  const calls: { table: string; kind: string; args: unknown[] }[] = [];
  (dataClient as jest.Mock).mockReturnValue({
    from: (table: string) => {
      let kind = 'select';
      const b: any = new Proxy(
        {},
        {
          get: (_t, prop: string) => {
            if (prop === 'then')
              return (resolve: (v: unknown) => void) =>
                resolve({ data: results[`${table}.${kind}`] ?? null, error: null });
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
const credit = { evaluateOrEscalate: jest.fn().mockResolvedValue({ status: 'manager_review' }) };
const fulfillment = { invoice: jest.fn().mockResolvedValue(undefined) };
const service = () =>
  new ApprovalsService(epoch as any, audit as any, credit as any, fulfillment as any);

beforeEach(() => {
  audit.record.mockClear();
  credit.evaluateOrEscalate.mockClear();
  fulfillment.invoice.mockClear();
});

describe('ApprovalsService.decide', () => {
  it('rechazar sin justificación (o corta) -> 400 y no toca la base', async () => {
    const calls = fakeDb({ 'orders.select': { id: 'o1', status: 'analyst_review' } });
    await expect(service().decide('o1', analyst, 'rejected', '   ')).rejects.toBeInstanceOf(BadRequestException);
    await expect(service().decide('o1', analyst, 'rejected', 'corto')).rejects.toBeInstanceOf(BadRequestException);
    expect(calls).toHaveLength(0);
  });

  it('aprobar: transición condicional, approvals, cierra la etapa, audita y factura', async () => {
    const calls = fakeDb({
      'orders.select': { id: 'o1', status: 'analyst_review' },
      'orders.update': [{ id: 'o1' }],
    });
    const r = await service().decide('o1', analyst, 'approved', '');
    expect(r).toEqual({ id: 'o1', status: 'approved' });
    const upd = calls.find((c) => c.table === 'orders' && c.kind === 'update')!;
    expect(upd.args[0]).toEqual({ status: 'approved' });
    expect(calls.some((c) => c.kind === 'eq' && c.args[0] === 'status' && c.args[1] === 'analyst_review')).toBe(true);
    const ap = calls.find((c) => c.table === 'approvals' && c.kind === 'insert')!;
    expect(ap.args[0]).toMatchObject({ order_id: 'o1', role: 'analyst', decision: 'approved', decided_by: 'u1' });
    expect(calls.some((c) => c.table === 'stage_events' && c.kind === 'update')).toBe(true);
    expect(audit.record).toHaveBeenCalledWith('Ana', 'approval_decided', 'order', 'o1', expect.anything());
    expect(fulfillment.invoice).toHaveBeenCalledWith('o1');
  });

  it('rechazar con justificación válida: estado rejected y sin facturar', async () => {
    fakeDb({
      'orders.select': { id: 'o1', status: 'manager_review' },
      'orders.update': [{ id: 'o1' }],
    });
    const r = await service().decide('o1', manager, 'rejected', 'Deuda histórica sin regularizar');
    expect(r.status).toBe('rejected');
    expect(fulfillment.invoice).not.toHaveBeenCalled();
  });

  it('segunda decisión: el pedido ya no está en revisión -> 409', async () => {
    fakeDb({ 'orders.select': { id: 'o1', status: 'approved' } });
    await expect(service().decide('o1', analyst, 'approved', '')).rejects.toBeInstanceOf(ConflictException);
  });

  it('carrera: la actualización condicional no afecta filas -> 409 y no registra nada', async () => {
    const calls = fakeDb({
      'orders.select': { id: 'o1', status: 'analyst_review' },
      'orders.update': [],
    });
    await expect(service().decide('o1', analyst, 'approved', '')).rejects.toBeInstanceOf(ConflictException);
    expect(calls.some((c) => c.table === 'approvals')).toBe(false);
    expect(fulfillment.invoice).not.toHaveBeenCalled();
  });

  it('rol que no corresponde al estado -> 403', async () => {
    fakeDb({ 'orders.select': { id: 'o1', status: 'manager_review' } });
    await expect(service().decide('o1', analyst, 'approved', '')).rejects.toBeInstanceOf(ForbiddenException);
  });
});

describe('ApprovalsService.approvePrice', () => {
  it('analista: aprueba el precio y sigue a la evaluación de crédito', async () => {
    fakeDb({
      'orders.select': { id: 'o1', status: 'pending_price_approval' },
      'orders.update': [{ id: 'o1' }],
    });
    const r = await service().approvePrice('o1', analyst);
    expect(audit.record).toHaveBeenCalledWith('Ana', 'price_approved', 'order', 'o1', expect.anything());
    expect(credit.evaluateOrEscalate).toHaveBeenCalledWith('o1');
    expect(r).toEqual({ id: 'o1', status: 'manager_review' });
  });

  it('otro rol -> 403; pedido que no espera precio -> 409', async () => {
    fakeDb({ 'orders.select': { id: 'o1', status: 'pending_price_approval' } });
    await expect(service().approvePrice('o1', manager)).rejects.toBeInstanceOf(ForbiddenException);
    fakeDb({ 'orders.select': { id: 'o1', status: 'analyst_review' } });
    await expect(service().approvePrice('o1', analyst)).rejects.toBeInstanceOf(ConflictException);
    expect(credit.evaluateOrEscalate).not.toHaveBeenCalled();
  });
});

describe('ApprovalsService.inbox', () => {
  it('calcula horas de espera desde la etapa abierta y marca overSla > 4 h', async () => {
    const h = (n: number) => new Date(Date.now() - n * 3600e3).toISOString();
    fakeDb({
      'orders.select': [
        {
          id: 'a', number: 'PED-1', status: 'analyst_review', total: '1000', created_at: h(10),
          client: { name: 'C1' }, decisions: [{ explanation: 'x' }],
          stages: [{ stage: 'human_approval', entered_at: h(5), left_at: null }],
        },
        {
          id: 'b', number: 'PED-2', status: 'analyst_review', total: '2000', created_at: h(10),
          client: { name: 'C2' }, decisions: [],
          stages: [{ stage: 'human_approval', entered_at: h(1), left_at: null }],
        },
      ],
    });
    const rows = await service().inbox(analyst);
    expect(rows[0]).toMatchObject({ id: 'a', overSla: true, clientName: 'C1', total: 1000 });
    expect(rows[1]).toMatchObject({ id: 'b', overSla: false });
    expect(await service().inbox({ ...analyst, role: 'seller' })).toEqual([]);
  });
});

describe('CreditService.evaluate', () => {
  const order = {
    id: 'o1', total: '12000', created_at: '2026-01-01T00:00:00Z',
    client: { score: 720, cnpj_age_years: 6, open_debt: 0 },
  };
  const governance = (enabled: boolean) => ({
    activeRules: jest.fn().mockResolvedValue({ version: 3, thresholds: DEFAULT_THRESHOLDS }),
    isEnabled: jest.fn().mockResolvedValue(enabled),
  });
  const svc = (enabled: boolean) =>
    new CreditService(epoch as any, audit as any, governance(enabled) as any, fulfillment as any);

  it('motor apagado: manager con «Motor apagado: aprobación manual»', async () => {
    const calls = fakeDb({ 'orders.select': order });
    const r = await svc(false).evaluate('o1');
    expect(r.status).toBe('manager_review');
    const dec = calls.find((c) => c.table === 'credit_decisions' && c.kind === 'insert')!;
    expect(dec.args[0]).toMatchObject({ outcome: 'manager', explanation: 'Motor apagado: aprobación manual' });
    expect(fulfillment.invoice).not.toHaveBeenCalled();
  });

  it('auto aprobado: factura, sin etapa de aprobación humana', async () => {
    const calls = fakeDb({ 'orders.select': order });
    const r = await svc(true).evaluate('o1');
    expect(r.status).toBe('approved');
    expect(fulfillment.invoice).toHaveBeenCalledWith('o1');
    expect(calls.some((c) => c.table === 'stage_events' && (c.args[0] as any)?.stage === 'human_approval')).toBe(false);
    expect(audit.record).toHaveBeenCalledWith('sistema', 'credit_decided', 'order', 'o1', expect.anything());
  });

  it('score bajo: analyst_review con etapa human_approval abierta', async () => {
    const calls = fakeDb({ 'orders.select': { ...order, client: { score: 650, cnpj_age_years: 6, open_debt: 0 } } });
    const r = await svc(true).evaluate('o1');
    expect(r.status).toBe('analyst_review');
    expect(calls.some((c) => c.table === 'stage_events' && (c.args[0] as any)?.stage === 'human_approval')).toBe(true);
  });
});

describe('CreditService.evaluateOrEscalate', () => {
  it('si evaluate lanza: manager_review y human_approval una sola vez', async () => {
    const calls = fakeDb({ 'orders.select': null, 'orders.update': [{ id: 'o1' }] });
    const svc = new CreditService(epoch as any, audit as any, {} as any, fulfillment as any);
    const r = await svc.evaluateOrEscalate('o1');
    expect(r.status).toBe('manager_review');
    expect(calls.some((c) => c.table === 'orders' && c.kind === 'update' && (c.args[0] as any).status === 'manager_review')).toBe(true);
    expect(calls.filter((c) => c.table === 'stage_events' && c.kind === 'insert')).toHaveLength(1);
  });

  it('no duplica human_approval si ya existe', async () => {
    const calls = fakeDb({ 'orders.select': null, 'orders.update': [{ id: 'o1' }], 'stage_events.select': [{ stage: 'human_approval' }] });
    const svc = new CreditService(epoch as any, audit as any, {} as any, fulfillment as any);
    await svc.evaluateOrEscalate('o1');
    expect(calls.some((c) => c.table === 'stage_events' && c.kind === 'insert')).toBe(false);
  });
});

describe('ApprovalsService.approvePrice con evaluación caída', () => {
  it('evaluate lanza: el pedido queda en manager_review, nunca en el tramo del analista', async () => {
    const calls = fakeDb({
      'orders.select': { id: 'o1', status: 'pending_price_approval' },
      'orders.update': [{ id: 'o1' }],
    });
    const governance = { activeRules: jest.fn().mockRejectedValue(new Error('caído')), isEnabled: jest.fn() };
    const realCredit = new CreditService(epoch as any, audit as any, governance as any, fulfillment as any);
    const svc = new ApprovalsService(epoch as any, audit as any, realCredit, fulfillment as any);
    const r = await svc.approvePrice('o1', analyst);
    expect(r.status).toBe('manager_review');
    const updates = calls.filter((c) => c.table === 'orders' && c.kind === 'update').map((c) => (c.args[0] as any).status);
    expect(updates[updates.length - 1]).toBe('manager_review');
  });
});

describe('CreditService.evaluateOrEscalate tras auto-aprobación', () => {
  it('falla invoice tras auto-aprobación: el estado no se pisa y no se abre human_approval', async () => {
    const order = { id: 'o1', total: '12000', created_at: '2026-01-01T00:00:00Z', client: { score: 720, cnpj_age_years: 6, open_debt: 0 } };
    // El update condicional no afecta filas (el pedido ya está approved) y la lectura devuelve su estado.
    const calls = fakeDb({ 'orders.select': { ...order, status: 'approved' }, 'orders.update': [] });
    const governance = {
      activeRules: jest.fn().mockResolvedValue({ version: 3, thresholds: DEFAULT_THRESHOLDS }),
      isEnabled: jest.fn().mockResolvedValue(true),
    };
    const failing = { invoice: jest.fn().mockRejectedValue(new Error('facturación caída')) };
    const svc = new CreditService(epoch as any, audit as any, governance as any, failing as any);
    const r = await svc.evaluateOrEscalate('o1');
    expect(r.status).toBe('approved');
    expect(calls.some((c) => c.table === 'stage_events' && c.kind === 'insert' && (c.args[0] as any).stage === 'human_approval')).toBe(false);
    expect(calls.some((c) => c.kind === 'in' && JSON.stringify(c.args[1]).includes('analyst_review'))).toBe(true);
  });
});
