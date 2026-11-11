import { BadRequestException, ConflictException } from '@nestjs/common';
import { dataClient } from '../common/supabase';
import { ReconciliationService } from './reconciliation.service';

jest.mock('../common/supabase');

const analyst = { id: 'a1', role: 'analyst' as const, name: 'Ana' };
const T1 = '11111111-1111-4111-8111-111111111111';
const B1 = '22222222-2222-4222-8222-222222222222';
const H = 'fecha,monto,referencia,cnpj_pagador';
const CNPJ = '12.345.000/0001-02';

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
const service = () => new ReconciliationService(epoch as any, audit as any);
const inserts = (calls: any[], table: string) => calls.filter((c) => c.table === table && c.kind === 'insert');
const updates = (calls: any[], table: string) => calls.filter((c) => c.table === table && c.kind === 'update');

beforeEach(() => audit.record.mockClear());

const boletoRow = (over: Record<string, unknown> = {}) => ({
  id: 'b1',
  number: 'BOL-00001-1',
  amount: 1000,
  status: 'open',
  due_date: '2026-12-01',
  invoices: { orders: { clients: { name: 'Cliente SA', cnpj: CNPJ } } },
  ...over,
});

describe('importCsv', () => {
  it('rechaza filas malas con 400 y los números de línea, sin tocar la base', async () => {
    const calls = fakeDb({});
    const csv = `${H}\n2026-11-09,10,A,${CNPJ}\nfecha-mala,10,A,${CNPJ}\n2026-11-09,x,A,${CNPJ}`;
    const err: any = await service().importCsv(csv).catch((e) => e);
    expect(err).toBeInstanceOf(BadRequestException);
    expect(err.getResponse().errors).toEqual([expect.stringContaining('Línea 3'), expect.stringContaining('Línea 4')]);
    expect(calls).toHaveLength(0);
  });

  it('es idempotente: no vuelve a insertar filas que ya existen en la época', async () => {
    const calls = fakeDb({
      'bank_transactions.select': [[{ id: 't1', date: '2026-11-09', amount: 1000, reference: 'BOL-00001-1', payer_cnpj: CNPJ }]],
      'matches.select': [[]],
      'boletos.select': [[]],
    });
    const r = await service().importCsv(`${H}\n2026-11-09,1000.00,BOL-00001-1,${CNPJ}`);
    expect(r).toMatchObject({ imported: 0, skipped: 1 });
    expect(inserts(calls, 'bank_transactions')).toHaveLength(0);
  });

  it('dos filas idénticas se importan dos veces si no existían (pago duplicado real)', async () => {
    const calls = fakeDb({ 'bank_transactions.select': [[]], 'matches.select': [[]], 'boletos.select': [[]] });
    const row = `2026-11-09,1000,BOL-00001-1,${CNPJ}`;
    const r = await service().importCsv(`${H}\n${row}\n${row}`);
    expect(r.imported).toBe(2);
    expect(inserts(calls, 'bank_transactions')[0].args[0]).toHaveLength(2);
  });

  it('persiste el exacto: boleto paid con transición condicional desde open y match exact', async () => {
    const calls = fakeDb({
      'bank_transactions.select': [[{ id: 't1', date: '2026-11-09', amount: 1000, reference: 'BOL-00001-1', payer_cnpj: CNPJ }]],
      'matches.select': [[]],
      'boletos.select': [[boletoRow()]],
      'boletos.update': [[{ id: 'b1' }]],
    });
    const r = await service().importCsv(`${H}\n2026-11-09,1000,BOL-00001-1,${CNPJ}`);
    expect(r.exact).toBe(1);
    const upd = updates(calls, 'boletos')[0];
    expect(upd.args[0]).toEqual({ status: 'paid' });
    expect(calls.some((c) => c.table === 'boletos' && c.kind === 'eq' && c.args[0] === 'status' && c.args[1] === 'open')).toBe(true);
    expect(inserts(calls, 'matches')[0].args[0]).toMatchObject({ transaction_id: 't1', boleto_id: 'b1', kind: 'exact' });
  });

  it('un parcial no se persiste ni cambia el boleto', async () => {
    const calls = fakeDb({
      'bank_transactions.select': [[{ id: 't1', date: '2026-11-09', amount: 500, reference: 'BOL-00001-1', payer_cnpj: CNPJ }]],
      'matches.select': [[]],
      'boletos.select': [[boletoRow()]],
    });
    const r = await service().importCsv(`${H}\n2026-11-09,500,BOL-00001-1,${CNPJ}`);
    expect(r).toMatchObject({ exact: 0, review: 1 });
    expect(updates(calls, 'boletos')).toHaveLength(0);
    expect(inserts(calls, 'matches')).toHaveLength(0);
  });
});

describe('resolve', () => {
  const setup = (txAmount: number, extra: Record<string, unknown[]> = {}) =>
    fakeDb({
      'bank_transactions.select': [{ id: 't1', amount: txAmount }],
      'boletos.select': [{ id: 'b1', amount: 1000, status: 'open' }],
      'boletos.update': [[{ id: 'b1' }]],
      ...extra,
    });

  it('pago parcial deja el boleto en partial, nunca paid', async () => {
    const calls = setup(400);
    const r = await service().resolve(T1, B1, analyst);
    expect(r.boletoStatus).toBe('partial');
    expect(updates(calls, 'boletos')[0].args[0]).toEqual({ status: 'partial' });
    expect(inserts(calls, 'matches')[0].args[0]).toMatchObject({ kind: 'manual' });
    expect(audit.record).toHaveBeenCalledWith('a1', 'reconciled', 'bank_transaction', T1, expect.anything());
  });

  it('monto igual deja el boleto en paid', async () => {
    setup(1000);
    expect((await service().resolve(T1, B1, analyst)).boletoStatus).toBe('paid');
  });

  it('409 si la transacción ya está conciliada (unicidad)', async () => {
    const calls = setup(1000, { 'matches.insert': [{ __error: { message: 'dup', code: '23505' } }] });
    await expect(service().resolve(T1, B1, analyst)).rejects.toBeInstanceOf(ConflictException);
    expect(updates(calls, 'boletos')).toHaveLength(0);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('409 si el boleto ya no está abierto', async () => {
    fakeDb({
      'bank_transactions.select': [{ id: 't1', amount: 1000 }],
      'boletos.select': [{ id: 'b1', amount: 1000, status: 'paid' }],
    });
    await expect(service().resolve(T1, B1, analyst)).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('resolve: validación', () => {
  it('400 si el boletoId no es un UUID', async () => {
    fakeDb({});
    await expect(service().resolve(T1, 'nope', analyst)).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('paginación', () => {
  it('lee más de 1000 filas en bloques con range', async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => ({ id: 't' + i, date: '2026-11-01', amount: 1, reference: 'X' + i, payer_cnpj: CNPJ }));
    const page2 = Array.from({ length: 5 }, (_, i) => ({ id: 'u' + i, date: '2026-11-01', amount: 1, reference: 'Y' + i, payer_cnpj: CNPJ }));
    fakeDb({ 'bank_transactions.select': [page1, page2], 'matches.select': [[]], 'boletos.select': [[]], 'outbox.select': [[]] });
    const r = await service().list();
    expect(r.review).toHaveLength(1005);
  });
});

describe('sendReminders: sin reclamar a quien pagó', () => {
  it('boleto vencido con pago en revisión o con su referencia sin conciliar no recibe recordatorio', async () => {
    const calls = fakeDb({
      'boletos.select': [[
        boletoRow({ id: 'b1', number: 'BOL-1', due_date: '2026-11-01' }),
        boletoRow({ id: 'b2', number: 'BOL-2', due_date: '2026-11-01' }),
        boletoRow({ id: 'b3', number: 'BOL-3', due_date: '2026-11-01' }),
      ]],
      'bank_transactions.select': [[
        { id: 't1', date: '2026-11-09', amount: 400, reference: 'BOL-1', payer_cnpj: CNPJ },
        { id: 't2', date: '2026-11-09', amount: 5, reference: 'BOL-2', payer_cnpj: '99.999.999/0001-99' },
      ]],
      'matches.select': [[]],
      'outbox.select': [[]],
    });
    const r = await service().sendReminders(new Date('2026-11-10T15:00:00Z'));
    expect((inserts(calls, 'outbox')[0].args[0] as any[]).map((x) => x.to_ref)).toEqual(['BOL-3']);
    expect(r.created).toBe(1);
  });

  it('tope de 25 por clic, primero los más vencidos y de mayor monto; informa cuántos quedan', async () => {
    const many = Array.from({ length: 30 }, (_, i) =>
      boletoRow({ id: 'b' + i, number: 'BOL-' + i, due_date: i === 29 ? '2026-10-01' : '2026-11-01', amount: 100 + i }),
    );
    const calls = fakeDb({ 'boletos.select': [many], 'bank_transactions.select': [[]], 'matches.select': [[]], 'outbox.select': [[]] });
    const r = await service().sendReminders(new Date('2026-11-10T15:00:00Z'));
    expect(r).toEqual({ created: 25, remaining: 5 });
    const rows = inserts(calls, 'outbox')[0].args[0] as any[];
    expect(rows[0].to_ref).toBe('BOL-29');
    expect(rows[1].to_ref).toBe('BOL-28');
  });
});

describe('sendReminders', () => {
  const now = new Date('2026-11-10T15:00:00Z');

  it('solo boletos open vencidos: nunca paid, partial ni sin vencer', async () => {
    const calls = fakeDb({
      'boletos.select': [
        [
          boletoRow({ id: 'b1', number: 'BOL-1', due_date: '2026-11-01' }),
          boletoRow({ id: 'b2', number: 'BOL-2', due_date: '2026-11-01', status: 'paid' }),
          boletoRow({ id: 'b3', number: 'BOL-3', due_date: '2026-11-01', status: 'partial' }),
          boletoRow({ id: 'b4', number: 'BOL-4', due_date: '2026-11-10' }),
          boletoRow({ id: 'b5', number: 'BOL-5', due_date: '2026-12-01' }),
        ],
      ],
      'outbox.select': [[]],
      'bank_transactions.select': [[]],
      'matches.select': [[]],
    });
    const r = await service().sendReminders(now);
    expect(r.created).toBe(1);
    const rows: any[] = inserts(calls, 'outbox')[0].args[0] as any[];
    expect(rows.map((x) => x.to_ref)).toEqual(['BOL-1']);
    expect(rows[0].kind).toBe('reminder');
  });

  it('no repite el recordatorio del mismo día', async () => {
    const calls = fakeDb({
      'boletos.select': [[boletoRow({ number: 'BOL-1', due_date: '2026-11-01' })]],
      'outbox.select': [[{ to_ref: 'BOL-1' }]],
      'bank_transactions.select': [[]],
      'matches.select': [[]],
    });
    const r = await service().sendReminders(now);
    expect(r.created).toBe(0);
    expect(inserts(calls, 'outbox')).toHaveLength(0);
  });
});
