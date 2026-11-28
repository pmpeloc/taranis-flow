import { Injectable, Logger } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { EpochService } from '../common/epoch.service';
import { dataClient } from '../common/supabase';
import { FulfillmentService } from '../fulfillment/fulfillment.service';
import { GovernanceService } from '../governance/governance.service';
import { CreditResult, evaluateCredit } from './credit-engine';

export type OrderStatus =
  | 'pending_price_approval'
  | 'analyst_review'
  | 'manager_review'
  | 'approved'
  | 'rejected'
  | 'invoiced'
  | 'dispatched';

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

@Injectable()
export class CreditService {
  private readonly logger = new Logger(CreditService.name);

  constructor(
    private readonly epoch: EpochService,
    private readonly audit: AuditService,
    private readonly governance: GovernanceService,
    private readonly fulfillment: FulfillmentService,
  ) {}

  // Orden de operaciones pensado para que el fallback de OrdersService no duplique etapas:
  // primero la decisión, luego la etapa de crédito, el estado y recién al final la etapa de
  // aprobación humana (el fallback además verifica que no exista antes de insertarla).
  async evaluate(orderId: string): Promise<{ status: OrderStatus }> {
    const db = dataClient();
    const epoch = await this.epoch.current();

    const order: any = check(
      await db
        .from('orders')
        .select('id, total, created_at, client:clients(score, cnpj_age_years, open_debt)')
        .eq('id', orderId)
        .maybeSingle(),
    );
    if (!order) throw new Error('Pedido no encontrado');

    const rules = await this.governance.activeRules();
    const enabled = await this.governance.isEnabled('credit_engine');
    const input = {
      amount: Number(order.total),
      score: Number(order.client.score),
      cnpjAgeYears: Number(order.client.cnpj_age_years),
      openDebt: Number(order.client.open_debt),
    };
    const result: CreditResult = enabled
      ? evaluateCredit(input, rules.thresholds, rules.version)
      : {
          outcome: 'manager',
          rule: 'engine_off',
          explanation: 'Motor apagado: aprobación manual',
        };

    const now = new Date().toISOString();
    check(
      await db.from('credit_decisions').insert({
        order_id: orderId,
        rule_version: rules.version,
        inputs: input,
        outcome: result.outcome,
        explanation: result.explanation,
        epoch,
      }),
    );
    // Crédito: desde el alta del pedido hasta que el motor decide.
    check(
      await db
        .from('stage_events')
        .insert({ order_id: orderId, stage: 'credit', entered_at: order.created_at, left_at: now, epoch }),
    );

    let status: OrderStatus;
    if (result.outcome === 'auto_approved') {
      status = 'approved';
      // La factura exige `approved`: sin este update el pedido quedaba en `analyst_review`
      // (estado inicial del alta) y aparecía en la bandeja como si el motor lo hubiera derivado.
      check(
        await db
          .from('orders')
          .update({ status })
          .eq('id', orderId)
          .in('status', ['analyst_review', 'pending_price_approval']),
      );
    } else {
      status = result.outcome === 'analyst' ? 'analyst_review' : 'manager_review';
      check(await db.from('orders').update({ status }).eq('id', orderId));
      check(
        await db
          .from('stage_events')
          .insert({ order_id: orderId, stage: 'human_approval', entered_at: now, epoch }),
      );
    }

    await this.audit.record('sistema', 'credit_decided', 'order', orderId, {
      outcome: result.outcome,
      rule: result.rule,
      ruleVersion: rules.version,
      explanation: result.explanation,
    });

    // Sin etapa de aprobación humana ni fila en approvals: pasa directo a facturación.
    if (result.outcome === 'auto_approved') await this.fulfillment.invoice(orderId);
    return { status };
  }

  // Evalúa; si la evaluación falla, el pedido no queda colgado ni en un tramo menor al que le
  // corresponde: pasa a aprobación del gerente (igual que con el motor apagado), sin duplicar la etapa.
  async evaluateOrEscalate(orderId: string): Promise<{ status: OrderStatus }> {
    try {
      return await this.evaluate(orderId);
    } catch (e) {
      this.logger.error(`Falló la evaluación de crédito de ${orderId}: ${(e as Error).message}`);
      const db = dataClient();
      const epoch = await this.epoch.current();
      // Solo escala lo que quedó sin decidir: un pedido ya aprobado o facturado no se pisa.
      const moved = check(
        await db
          .from('orders')
          .update({ status: 'manager_review' })
          .eq('id', orderId)
          .in('status', ['analyst_review', 'pending_price_approval', 'manager_review'])
          .select('id'),
      ) as unknown[] | null;
      if (!moved || moved.length === 0) {
        const current: any = check(
          await db.from('orders').select('status').eq('id', orderId).maybeSingle(),
        );
        return { status: (current?.status ?? 'manager_review') as OrderStatus };
      }
      const existing = check(
        await db.from('stage_events').select('stage').eq('order_id', orderId).eq('stage', 'human_approval'),
      ) as unknown[] | null;
      if (!existing || existing.length === 0) {
        check(
          await db
            .from('stage_events')
            .insert({ order_id: orderId, stage: 'human_approval', entered_at: new Date().toISOString(), epoch }),
        );
      }
      return { status: 'manager_review' };
    }
  }
}
