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

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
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
      // Número correlativo FAT-00001 (como el seed): máximo numérico + 1.
      const numbers = (check(await db.from('invoices').select('number').eq('epoch', epoch)) ??
        []) as { number: string }[];
      const seq =
        numbers.reduce((m, r) => Math.max(m, parseInt(r.number.replace(/\D/g, ''), 10) || 0), 0) + 1;
      const padded = String(seq).padStart(5, '0');
      const invoiceNumber = `FAT-${padded}`;

      const invoice: any = check(
        await db
          .from('invoices')
          .insert({ order_id: orderId, number: invoiceNumber, amount: order.total, epoch })
          .select('id')
          .single(),
      );
      invoiceId = invoice.id;

      const boletos = buildBoletos(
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
      if (invoiceId) await db.from('invoices').delete().eq('id', invoiceId);
      await db.from('dispatch_orders').delete().eq('order_id', orderId);
      await db.from('stage_events').delete().eq('order_id', orderId).in('stage', ['billing', 'dispatch']);
      await db.from('orders').update({ status: 'approved' }).eq('id', orderId).eq('status', 'invoiced');
      throw e;
    }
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
    // Transición condicional: un doble clic no despacha dos veces.
    const claimed: any[] | null = check(
      await db
        .from('orders')
        .update({ status: 'dispatched' })
        .eq('id', orderId)
        .eq('status', 'invoiced')
        .select('id'),
    );
    if (!claimed || claimed.length === 0) {
      throw new ConflictException('El pedido ya fue despachado');
    }
    const now = new Date().toISOString();
    check(await db.from('dispatch_orders').update({ dispatched_at: now }).eq('order_id', orderId));
    check(
      await db
        .from('stage_events')
        .update({ left_at: now })
        .eq('order_id', orderId)
        .eq('stage', 'dispatch')
        .is('left_at', null),
    );
    await this.audit.record(user.name, 'dispatched', 'order', orderId, {});
    return { id: orderId, status: 'dispatched' };
  }
}
