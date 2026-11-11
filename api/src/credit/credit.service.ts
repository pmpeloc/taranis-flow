import { Injectable } from '@nestjs/common';
import { EpochService } from '../common/epoch.service';
import { dataClient } from '../common/supabase';

export type OrderStatus =
  | 'pending_price_approval'
  | 'analyst_review'
  | 'manager_review'
  | 'approved'
  | 'rejected'
  | 'invoiced'
  | 'dispatched';

// STUB (Task 5): deja el pedido en revisión del gerente. La Task 6 reemplaza el cuerpo
// por la evaluación de crédito real, manteniendo esta firma.
@Injectable()
export class CreditService {
  constructor(private readonly epoch: EpochService) {}

  async evaluate(orderId: string): Promise<{ status: OrderStatus }> {
    const db = dataClient();
    const epoch = await this.epoch.current();
    const now = new Date().toISOString();
    const status: OrderStatus = 'manager_review';
    const steps = [
      db.from('stage_events').insert({ order_id: orderId, stage: 'credit', entered_at: now, left_at: now, epoch }),
      db.from('stage_events').insert({ order_id: orderId, stage: 'human_approval', entered_at: now, epoch }),
      db.from('orders').update({ status }).eq('id', orderId),
    ];
    for (const step of steps) {
      const { error } = await step;
      if (error) throw new Error(error.message);
    }
    return { status };
  }
}
