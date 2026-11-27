import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { EpochService } from '../common/epoch.service';
import { AuthUser } from '../common/roles.decorator';
import { dataClient } from '../common/supabase';
import { buildBoletos, PaymentTerms } from './billing';

const MAX_NUMBER_ATTEMPTS = 3;

// Propaga el código de Postgres (ej. 23505) para poder reintentar ante colisiones.
function check<T>(res: { data: T; error: { message: string; code?: string } | null }): T {
  if (res.error) throw Object.assign(new Error(res.error.message), { code: res.error.code });
  return res.data;
}

@Injectable()
export class FulfillmentService {
  private readonly logger = new Logger(FulfillmentService.name);

  constructor(
    private readonly epoch: EpochService,
    private readonly audit: AuditService,
  ) {}

  // Factura simulada + boletos + orden de despacho. Idempotente: solo factura desde `approved`;
  // si otra llamada ya la pasó a `invoiced`, no actualiza ninguna fila y retorna sin duplicar.
  // Limitación conocida: si el proceso muere entre el claim y el final, el pedido queda en
  // `invoiced` sin factura completa (la compensación no corre); no hay reaper en la demo.
  async invoice(orderId: string): Promise<void> {
    const db = dataClient();
    const epoch = await this.epoch.current();
    const order: any = check(
      await db
        .from('orders')
        .select('id, number, status, total, payment_terms, freight_mode')
        .eq('id', orderId)
        .maybeSingle(),
    );
    if (!order || order.status !== 'approved') return;

    const claimed: any[] | null = check(
      await db
        .from('orders')
        .update({ status: 'invoiced' })
        .eq('id', orderId)
        .eq('status', 'approved')
        .select('id'),
    );
    if (!claimed || claimed.length === 0) return;

    const now = new Date();
    const nowIso = now.toISOString();
    let invoiceId: string | null = null;
    try {
      let invoiceNumber = '';
      let boletos: ReturnType<typeof buildBoletos> = [];
      // Número correlativo FAT-00001 (como el seed): máximo numérico + 1; ante colisión (23505)
      // se recalcula y se reintenta, borrando antes lo insertado en el intento anterior.
      for (let attempt = 1; attempt <= MAX_NUMBER_ATTEMPTS; attempt++) {
        // El máximo lo resuelve la base (ver la numeración de pedidos: el tope de 1.000 filas).
        const numbers = (check(
          await db
            .from('invoices')
            .select('number')
            .eq('epoch', epoch)
            .order('number', { ascending: false })
            .limit(1),
        ) ?? []) as { number: string }[];
        const seq =
          numbers.reduce((m, r) => Math.max(m, parseInt(r.number.replace(/\D/g, ''), 10) || 0), 0) + 1;
        const padded = String(seq).padStart(5, '0');
        invoiceNumber = `FAT-${padded}`;
        try {
          const invoice: any = check(
            await db
              .from('invoices')
              .insert({ order_id: orderId, number: invoiceNumber, amount: order.total, epoch })
              .select('id')
              .single(),
          );
          invoiceId = invoice.id;
          boletos = buildBoletos(
            Number(order.total),
            order.payment_terms as PaymentTerms,
            now,
            `BOL-${padded}`,
          );
          if (boletos.length) {
            check(
              await db.from('boletos').insert(
                boletos.map((b) => ({
                  invoice_id: invoiceId,
                  number: b.number,
                  due_date: b.dueDate.toISOString().slice(0, 10),
                  amount: b.amount,
                  status: 'open',
                  epoch,
                })),
              ),
            );
          }
          break;
        } catch (e) {
          if ((e as { code?: string }).code !== '23505') throw e;
          if (invoiceId) {
            await this.cleanup(orderId, invoiceId, false);
            invoiceId = null;
          }
          if (attempt === MAX_NUMBER_ATTEMPTS) {
            throw new ConflictException('No se pudo asignar un número de factura, intentá de nuevo');
          }
        }
      }
      check(
        await db.from('dispatch_orders').insert({
          order_id: orderId,
          freight_mode: order.freight_mode,
          released_at: nowIso,
          epoch,
        }),
      );
      // Facturación: de la aprobación a la factura (aquí ≈ el mismo instante); despacho queda abierto.
      check(
        await db.from('stage_events').insert([
          { order_id: orderId, stage: 'billing', entered_at: nowIso, left_at: nowIso, epoch },
          { order_id: orderId, stage: 'dispatch', entered_at: nowIso, epoch },
        ]),
      );
      await this.audit.record('sistema', 'invoice_created', 'order', orderId, {
        invoice: invoiceNumber,
        amount: Number(order.total),
        boletos: boletos.length,
        simulated: true,
      });
    } catch (e) {
      // Compensación: el pedido vuelve a `approved` (visible, reintentable) sin restos a medias.
      this.logger.error(`Falló la facturación de ${order.number}: ${(e as Error).message}`);
      await this.cleanup(orderId, invoiceId, true);
      throw e;
    }
  }

  // Borra lo creado por una facturación fallida, paso a paso y chequeando cada error. Con
  // `revert`, devuelve el pedido a `approved` (desde `invoiced`) solo si la limpieza quedó completa.
  // Nunca lanza con `revert`: el error original es el que se relanza.
  private async cleanup(orderId: string, invoiceId: string | null, revert: boolean): Promise<void> {
    const db = dataClient();
    const steps: [string, () => PromiseLike<{ error: { message: string } | null }>][] = [];
    if (invoiceId) steps.push(['boletos', () => db.from('boletos').delete().eq('invoice_id', invoiceId)]);
    if (revert) {
      steps.push(['dispatch_orders', () => db.from('dispatch_orders').delete().eq('order_id', orderId)]);
      steps.push([
        'stage_events',
        () => db.from('stage_events').delete().eq('order_id', orderId).in('stage', ['billing', 'dispatch']),
      ]);
    }
    if (invoiceId) steps.push(['invoices', () => db.from('invoices').delete().eq('id', invoiceId)]);
    let clean = true;
    for (const [name, run] of steps) {
      const { error } = await run();
      if (error) {
        clean = false;
        this.logger.error(`Compensación de ${orderId}: falló limpiar ${name}: ${error.message}`);
      }
    }
    if (!revert) {
      if (!clean) throw new Error('No se pudo limpiar el intento de facturación');
      return;
    }
    if (!clean) return; // queda `invoiced` con restos: no se revierte para no duplicar
    const { error } = await db
      .from('orders')
      .update({ status: 'approved' })
      .eq('id', orderId)
      .eq('status', 'invoiced');
    if (error) this.logger.error(`Compensación de ${orderId}: falló volver a approved: ${error.message}`);
  }

  // Órdenes liberadas y aún sin despachar. Las `approved` con factura fallida no aparecen.
  async list() {
    const epoch = await this.epoch.current();
    const rows: any[] | null = check(
      await dataClient()
        .from('dispatch_orders')
        .select(
          'order_id, freight_mode, released_at, order:orders(number, status, client:clients(name, city, region))',
        )
        .eq('epoch', epoch)
        .is('dispatched_at', null)
        .not('released_at', 'is', null)
        .order('released_at'),
    );
    return (rows ?? [])
      .filter((r) => r.order?.status === 'invoiced')
      .map((r) => ({
        orderId: r.order_id,
        number: r.order.number,
        clientName: r.order.client?.name ?? '',
        city: r.order.client?.city ?? '',
        region: r.order.client?.region ?? '',
        freightMode: r.freight_mode,
        releasedAt: r.released_at,
      }));
  }

  async dispatch(orderId: string, user: AuthUser): Promise<{ id: string; status: string }> {
    if (user.role !== 'warehouse') throw new ForbiddenException('Rol sin permiso');
    const db = dataClient();
    const order: any = check(
      await db.from('orders').select('id, status').eq('id', orderId).maybeSingle(),
    );
    if (!order) throw new NotFoundException('Pedido no encontrado');
    if (order.status !== 'invoiced') {
      throw new ConflictException('El pedido no está liberado para despacho o ya fue despachado');
    }
    // Claim sobre dispatch_orders (dispatched_at is null): un doble clic no despacha dos veces.
    // El estado del pedido pasa a `dispatched` al final; si algo falla antes, se revierte el claim.
    const now = new Date().toISOString();
    const claimed: any[] | null = check(
      await db
        .from('dispatch_orders')
        .update({ dispatched_at: now })
        .eq('order_id', orderId)
        .is('dispatched_at', null)
        .select('order_id'),
    );
    if (!claimed || claimed.length === 0) {
      throw new ConflictException('El pedido ya fue despachado');
    }
    try {
      check(
        await db
          .from('stage_events')
          .update({ left_at: now })
          .eq('order_id', orderId)
          .eq('stage', 'dispatch')
          .is('left_at', null),
      );
      const moved: any[] | null = check(
        await db
          .from('orders')
          .update({ status: 'dispatched' })
          .eq('id', orderId)
          .eq('status', 'invoiced')
          .select('id'),
      );
      if (!moved || moved.length === 0) throw new ConflictException('El pedido ya fue despachado');
    } catch (e) {
      // Revierte el claim (y la etapa) para que el pedido pueda despacharse de nuevo.
      const r1 = await db.from('stage_events').update({ left_at: null }).eq('order_id', orderId).eq('stage', 'dispatch');
      const r2 = await db.from('dispatch_orders').update({ dispatched_at: null }).eq('order_id', orderId);
      for (const r of [r1, r2]) {
        if (r.error) this.logger.error(`Despacho de ${orderId}: falló la reversión: ${r.error.message}`);
      }
      throw e;
    }
    await this.audit.record(user.name, 'dispatched', 'order', orderId, {});
    return { id: orderId, status: 'dispatched' };
  }
}
