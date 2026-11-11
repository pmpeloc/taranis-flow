import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { EpochService } from '../common/epoch.service';
import { AuthUser } from '../common/roles.decorator';
import { dataClient } from '../common/supabase';
import { parseStatementCsv } from './csv';
import { BankTx, Boleto, match, MatchResult } from './matcher';

// Propaga el código de Postgres (ej. 23505) para distinguir colisiones de unicidad.
function check<T>(res: { data: T; error: { message: string; code?: string } | null }): T {
  if (res.error) throw Object.assign(new Error(res.error.message), { code: res.error.code });
  return res.data;
}

const PAGE = 1000;
const MAX_REMINDERS = 25;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// PostgREST corta en 1000 filas: lee en bloques con .range hasta agotar (orden estable obligatorio).
async function fetchAll<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: { message: string; code?: string } | null }>): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const rows = check(await page(from, from + PAGE - 1)) ?? [];
    all.push(...rows);
    if (rows.length < PAGE) return all;
  }
}

const cents = (n: number) => Math.round(Number(n) * 100);
const digits = (s: string | null) => (s ?? '').replace(/\D/g, '');

@Injectable()
export class ReconciliationService {
  constructor(
    private readonly epoch: EpochService,
    private readonly audit: AuditService,
  ) {}

  // Transacciones de la época sin conciliar, en orden estable (fecha, id).
  private async unmatchedTxs(epoch: number) {
    const db = dataClient();
    const txs = (await fetchAll((f, t) => db.from('bank_transactions').select('id, date, amount, reference, payer_cnpj').eq('epoch', epoch).order('id').range(f, t))) as any[];
    const matched = await fetchAll<{ transaction_id: string }>((f, t) => db.from('matches').select('transaction_id').eq('epoch', epoch).order('transaction_id').range(f, t));
    const done = new Set(matched.map((m) => m.transaction_id));
    return txs.filter((t) => !done.has(t.id)).sort((a, b) => (a.date + a.id).localeCompare(b.date + b.id));
  }

  // Boletos de la época con el CNPJ del cliente (boleto → factura → pedido → cliente).
  private async boletos(epoch: number) {
    const rows = (await fetchAll((f, t) =>
      dataClient()
        .from('boletos')
        .select('id, number, amount, status, due_date, invoices(orders(number, clients(name, cnpj)))')
        .eq('epoch', epoch)
        .order('id')
        .range(f, t),
    )) as any[];
    return rows.map((r) => ({
      id: r.id as string,
      number: r.number as string,
      amount: Number(r.amount),
      status: r.status as Boleto['status'],
      dueDate: r.due_date as string,
      payerCnpj: (r.invoices?.orders?.clients?.cnpj ?? null) as string | null,
      clientName: (r.invoices?.orders?.clients?.name ?? '') as string,
    }));
  }

  private toMatchInput(txs: any[]): BankTx[] {
    return txs.map((t) => ({ id: t.id, amount: Number(t.amount), reference: t.reference, payerCnpj: t.payer_cnpj }));
  }

  // Importa el extracto (idempotente) y concilia automáticamente lo exacto.
  async importCsv(csv: string) {
    const { rows, errors } = parseStatementCsv(typeof csv === 'string' ? csv : '');
    if (errors.length > 0) throw new BadRequestException({ message: 'El extracto tiene errores', errors });

    const db = dataClient();
    const epoch = await this.epoch.current();
    const key = (d: string, a: number, r: string | null, c: string | null) => `${d}|${cents(a)}|${r ?? ''}|${digits(c)}`;
    // Multiconjunto de lo ya existente: dos filas idénticas legítimas (pago duplicado) se importan una sola vez cada una.
    const existing = new Map<string, number>();
    const current = (await fetchAll((f, t) => db.from('bank_transactions').select('date, amount, reference, payer_cnpj').eq('epoch', epoch).order('id').range(f, t))) as any[];
    for (const t of current) {
      const k = key(t.date, t.amount, t.reference, t.payer_cnpj);
      existing.set(k, (existing.get(k) ?? 0) + 1);
    }
    const fresh = rows.filter((r) => {
      const k = key(r.date, r.amount, r.reference, r.payerCnpj);
      const left = existing.get(k) ?? 0;
      if (left > 0) {
        existing.set(k, left - 1);
        return false;
      }
      return true;
    });
    if (fresh.length > 0) {
      check(
        await db.from('bank_transactions').insert(
          fresh.map((r) => ({ date: r.date, amount: r.amount, reference: r.reference, payer_cnpj: r.payerCnpj, epoch })),
        ),
      );
    }
    const result = await this.reconcile(epoch);
    return { imported: fresh.length, skipped: rows.length - fresh.length, exact: result.exact.length, review: result.review.length };
  }

  // Cruza lo no conciliado y persiste solo los exactos: el boleto pasa a paid con transición condicional desde open.
  private async reconcile(epoch: number): Promise<MatchResult> {
    const db = dataClient();
    const txs = await this.unmatchedTxs(epoch);
    const boletos = await this.boletos(epoch);
    const result = match(this.toMatchInput(txs), boletos);
    const persisted: MatchResult['exact'] = [];
    for (const m of result.exact) {
      const claimed = check(
        await db.from('boletos').update({ status: 'paid' }).eq('id', m.boletoId).eq('status', 'open').select('id'),
      ) as any[] | null;
      if (!claimed || claimed.length === 0) continue; // otra corrida ya lo pagó
      try {
        check(await db.from('matches').insert({ transaction_id: m.txId, boleto_id: m.boletoId, kind: 'exact', epoch }));
        persisted.push(m);
      } catch (e) {
        // Compensación: sin match no puede quedar el boleto como pagado.
        await db.from('boletos').update({ status: 'open' }).eq('id', m.boletoId).eq('status', 'paid');
        if ((e as any).code !== '23505') throw e;
      }
    }
    return { exact: persisted, review: result.review };
  }

  async list() {
    const db = dataClient();
    const epoch = await this.epoch.current();
    const txs = await this.unmatchedTxs(epoch);
    const boletos = await this.boletos(epoch);
    const byId = new Map(boletos.map((b) => [b.id, b]));
    const { review } = match(this.toMatchInput(txs), boletos);
    const txById = new Map(txs.map((t) => [t.id, t]));

    const matchRows = (await fetchAll((f, t) =>
      db
        .from('matches')
        .select('kind, bank_transactions(date, amount, reference), boletos(number, amount, status)')
        .eq('epoch', epoch)
        .order('transaction_id')
        .range(f, t),
    )) as any[];
    const matched = matchRows
      .map((m) => ({
        kind: m.kind as string,
        date: m.bank_transactions?.date as string,
        amount: Number(m.bank_transactions?.amount),
        boletoNumber: m.boletos?.number as string,
        boletoStatus: m.boletos?.status as string,
      }))
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, 50);

    const outbox = (check(
      await db.from('outbox').select('id, kind, to_ref, body, created_at').eq('epoch', epoch).order('created_at', { ascending: false }).limit(30),
    ) ?? []) as any[];

    return {
      matchedCount: matchRows.length,
      matched,
      review: review.map((r) => {
        const t = txById.get(r.txId);
        const c = r.candidateBoletoId ? byId.get(r.candidateBoletoId) : undefined;
        return {
          txId: r.txId,
          date: t.date as string,
          amount: Number(t.amount),
          reference: (t.reference ?? '') as string,
          reason: r.reason,
          candidate: c ? { id: c.id, number: c.number, amount: c.amount, status: c.status, clientName: c.clientName } : null,
        };
      }),
      outbox: outbox.map((o) => ({ id: o.id, kind: o.kind, to: o.to_ref, body: o.body, createdAt: o.created_at })),
    };
  }

  // Resolución humana: concilia un pago contra un boleto elegido. Igual monto → paid; menor → partial.
  async resolve(txId: string, boletoId: string, user: AuthUser) {
    if (!UUID.test(boletoId) || !UUID.test(txId)) throw new BadRequestException('Identificador inválido');
    const db = dataClient();
    const epoch = await this.epoch.current();
    const tx: any = check(await db.from('bank_transactions').select('id, amount').eq('id', txId).eq('epoch', epoch).maybeSingle());
    if (!tx) throw new NotFoundException('Transacción no encontrada');
    const boleto: any = check(await db.from('boletos').select('id, amount, status').eq('id', boletoId).eq('epoch', epoch).maybeSingle());
    if (!boleto) throw new NotFoundException('Boleto no encontrado');
    if (boleto.status !== 'open') throw new ConflictException('El boleto ya no está abierto');

    const status = cents(tx.amount) >= cents(boleto.amount) ? 'paid' : 'partial';
    try {
      check(await db.from('matches').insert({ transaction_id: txId, boleto_id: boletoId, kind: 'manual', epoch }));
    } catch (e) {
      if ((e as any).code === '23505') throw new ConflictException('La transacción ya está conciliada');
      throw e;
    }
    const claimed = check(
      await db.from('boletos').update({ status }).eq('id', boletoId).eq('status', 'open').select('id'),
    ) as any[] | null;
    if (!claimed || claimed.length === 0) {
      await db.from('matches').delete().eq('transaction_id', txId);
      throw new ConflictException('El boleto ya no está abierto');
    }
    await this.audit.record(user.id, 'reconciled', 'bank_transaction', txId, { boletoId, boletoStatus: status });
    return { txId, boletoId, boletoStatus: status };
  }

  // Recordatorios simulados: solo boletos open ya vencidos y no recordados hoy. Nada se envía; queda en outbox.
  async sendReminders(now: Date = new Date()) {
    const db = dataClient();
    const epoch = await this.epoch.current();
    const today = now.toISOString().slice(0, 10);
    const boletos = await this.boletos(epoch);
    // Un boleto con un pago sin conciliar (en revisión, o con su referencia en el extracto) no se reclama.
    const txs = await this.unmatchedTxs(epoch);
    const withPayment = new Set<string>();
    for (const r of match(this.toMatchInput(txs), boletos).review) if (r.candidateBoletoId) withPayment.add(r.candidateBoletoId);
    const refs = new Set(txs.map((t) => t.reference));
    const overdue = boletos
      .filter((b) => b.status === 'open' && b.dueDate < today && !withPayment.has(b.id) && !refs.has(b.number))
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.amount - a.amount);
    const sent = (await fetchAll<{ to_ref: string }>((f, t) =>
      db.from('outbox').select('to_ref').eq('epoch', epoch).eq('kind', 'reminder').gte('created_at', `${today}T00:00:00.000Z`).order('id').range(f, t),
    ));
    const already = new Set(sent.map((s) => s.to_ref));
    const pending = overdue.filter((b) => !already.has(b.number));
    const rows = pending.slice(0, MAX_REMINDERS).map((b) => ({
      kind: 'reminder',
      to_ref: b.number,
      body: `Recordatorio simulado para ${b.clientName}: el boleto ${b.number} por USD ${b.amount.toFixed(2)} venció el ${b.dueDate}.`,
      epoch,
    }));
    if (rows.length > 0) check(await db.from('outbox').insert(rows));
    return { created: rows.length, remaining: pending.length - rows.length };
  }
}
