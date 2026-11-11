import { Injectable } from '@nestjs/common';
import { dataClient } from '../common/supabase';
import { EpochService } from '../common/epoch.service';
import { OrderWithStages, summarize } from './metrics';

const PAGE = 1000;

@Injectable()
export class MetricsService {
  constructor(private readonly epoch: EpochService) {}

  async summary() {
    const epoch = await this.epoch.current();
    const orders: OrderWithStages[] = [];
    // PostgREST devuelve como máximo 1000 filas: se pagina con .range.
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await dataClient()
        .from('orders')
        .select(
          'id, simulated, pilot, stages:stage_events(stage, entered_at, left_at), decisions:credit_decisions(outcome)',
        )
        .eq('epoch', epoch)
        .order('id')
        .range(from, from + PAGE - 1);
      if (error) throw new Error(error.message);
      for (const row of data ?? []) {
        const decisions = (row.decisions ?? []) as { outcome: string }[];
        orders.push({
          simulated: row.simulated,
          pilot: row.pilot,
          outcome: decisions.length ? decisions[decisions.length - 1].outcome : null,
          stages: row.stages ?? [],
        });
      }
      if (!data || data.length < PAGE) break;
    }
    return summarize(orders, new Date());
  }
}
