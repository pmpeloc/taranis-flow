import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { EpochService } from '../common/epoch.service';
import { AuthUser } from '../common/roles.decorator';
import { dataClient } from '../common/supabase';
import { CreditService } from '../credit/credit.service';
import { FulfillmentService } from '../fulfillment/fulfillment.service';

const HOUR = 3600e3;
export const SLA_HOURS = 4;
const MIN_JUSTIFICATION = 10;

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

// Estado de revisión -> rol que puede decidir.
const REVIEW_ROLE: Record<string, 'analyst' | 'manager'> = {
  analyst_review: 'analyst',
  manager_review: 'manager',
};

@Injectable()
export class ApprovalsService {
  constructor(
    private readonly epoch: EpochService,
    private readonly audit: AuditService,
    private readonly credit: CreditService,
    private readonly fulfillment: FulfillmentService,
  ) {}

  async inbox(user: AuthUser) {
    const statuses =
      user.role === 'analyst'
        ? ['analyst_review', 'pending_price_approval']
        : user.role === 'manager'
          ? ['manager_review']
          : [];
    if (!statuses.length) return [];
    const epoch = await this.epoch.current();
    const rows: any[] | null = check(
      await dataClient()
        .from('orders')
        .select(
          'id, number, status, total, created_at, client:clients(name), decisions:credit_decisions(explanation), stages:stage_events(stage, entered_at, left_at)',
        )
        .eq('epoch', epoch)
        .in('status', statuses)
        .order('created_at'),
    );
    const now = Date.now();
    return (rows ?? []).map((o) => {
      const open = (o.stages ?? []).find((s: any) => s.stage === 'human_approval' && !s.left_at);
      const since = new Date(open?.entered_at ?? o.created_at).getTime();
      const waitingHours = Math.max(0, Math.round(((now - since) / HOUR) * 10) / 10);
      return {
        id: o.id,
        number: o.number,
        status: o.status,
        total: Number(o.total),
        clientName: o.client?.name ?? '',
        explanation: o.decisions?.[0]?.explanation ?? null,
        waitingHours,
        overSla: waitingHours > SLA_HOURS,
      };
    });
  }

  async decide(
    orderId: string,
    user: AuthUser,
    decision: 'approved' | 'rejected',
    justification: string,
  ): Promise<{ id: string; status: string }> {
    if (decision !== 'approved' && decision !== 'rejected') {
      throw new BadRequestException('La decisión debe ser approved o rejected');
    }
    const text = typeof justification === 'string' ? justification.trim() : '';
    if (decision === 'rejected' && text.length < MIN_JUSTIFICATION) {
      throw new BadRequestException(
        `Rechazar exige una justificación de al menos ${MIN_JUSTIFICATION} caracteres`,
      );
    }

    const db = dataClient();
    const order: any = check(
      await db.from('orders').select('id, status').eq('id', orderId).maybeSingle(),
    );
    if (!order) throw new NotFoundException('Pedido no encontrado');
    const required = REVIEW_ROLE[order.status];
    if (!required) throw new ConflictException('El pedido ya no está en revisión');
    if (user.role !== required) throw new ForbiddenException('Rol sin permiso para este pedido');

    // Transición condicional: si otra decisión ganó la carrera, no se actualiza ninguna fila.
    const newStatus = decision === 'approved' ? 'approved' : 'rejected';
    const moved: any[] | null = check(
      await db
        .from('orders')
        .update({ status: newStatus })
        .eq('id', orderId)
        .eq('status', order.status)
        .select('id'),
    );
    if (!moved || moved.length === 0) {
      throw new ConflictException('El pedido ya fue resuelto por otra persona');
    }

    const epoch = await this.epoch.current();
    const now = new Date().toISOString();
    check(
      await db.from('approvals').insert({
        order_id: orderId,
        role: required,
        decided_by: user.id,
        decision,
        justification: text,
        decided_at: now,
        epoch,
      }),
    );
    check(
      await db
        .from('stage_events')
        .update({ left_at: now })
        .eq('order_id', orderId)
        .eq('stage', 'human_approval')
        .is('left_at', null),
    );
    await this.audit.record(user.name, 'approval_decided', 'order', orderId, {
      role: required,
      decision,
      justification: text,
    });
    if (decision === 'approved') await this.fulfillment.invoice(orderId);
    return { id: orderId, status: newStatus };
  }

  // El analista aprueba el precio fuera de tabla; el pedido sigue a la evaluación de crédito.
  async approvePrice(orderId: string, user: AuthUser): Promise<{ id: string; status: string }> {
    if (user.role !== 'analyst') throw new ForbiddenException('Rol sin permiso');
    const db = dataClient();
    const order: any = check(
      await db.from('orders').select('id, status').eq('id', orderId).maybeSingle(),
    );
    if (!order) throw new NotFoundException('Pedido no encontrado');
    if (order.status !== 'pending_price_approval') {
      throw new ConflictException('El pedido no está esperando aprobación de precio');
    }
    // Reclamo atómico del pedido: una segunda aprobación simultánea no actualiza ninguna fila.
    const claimed: any[] | null = check(
      await db
        .from('orders')
        .update({ status: 'analyst_review' })
        .eq('id', orderId)
        .eq('status', 'pending_price_approval')
        .select('id'),
    );
    if (!claimed || claimed.length === 0) {
      throw new ConflictException('El precio ya fue aprobado por otra persona');
    }
    await this.audit.record(user.name, 'price_approved', 'order', orderId, {});
    const evaluated = await this.credit.evaluateOrEscalate(orderId);
    return { id: orderId, status: evaluated.status };
  }
}
