import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { AuditService } from '../audit/audit.service';
import { dataClient } from '../common/supabase';
import { EpochService } from '../common/epoch.service';
import { SAMPLE_RESULTS } from '../extraction/sample-results';
import { generateSeed, SeedData } from './seed-generator';

// Tamaño de lote de inserción: PostgREST limita el payload de cada request.
const BATCH_SIZE = 500;

// Orden de inserción respetando las claves foráneas.
const INSERT_ORDER: (keyof SeedData)[] = [
  'clients',
  'products',
  'rule_versions',
  'flags',
  'orders',
  'order_items',
  'stage_events',
  'credit_decisions',
  'approvals',
  'invoices',
  'boletos',
  'dispatch_orders',
  'bank_transactions',
  'matches',
];

@Injectable()
export class DemoService {
  private readonly logger = new Logger(DemoService.name);
  // Candado en memoria: la demo corre en una sola instancia. Con réplicas haría
  // falta un lock en la base.
  private running = false;

  constructor(
    private readonly epoch: EpochService,
    private readonly audit: AuditService,
  ) {}

  // Reinicio diario a las 06:00 UTC.
  @Cron('0 0 6 * * *', { timeZone: 'UTC' })
  async dailyReset(): Promise<void> {
    try {
      await this.reset('daily');
    } catch (e) {
      this.logger.error(`Falló el reinicio diario: ${(e as Error).message}`);
    }
  }

  async reset(origin: 'button' | 'daily'): Promise<void> {
    if (this.running)
      throw new ConflictException('Ya hay un reinicio en curso');
    this.running = true;
    try {
      const db = dataClient();
      // La época se lee antes de vaciar: truncate también borra la auditoría.
      const next = (await this.epoch.current()) + 1;

      const { error: truncateError } = await db.rpc('truncate_demo_data');
      if (truncateError) throw new Error(truncateError.message);

      // Primera entrada de la época nueva.
      await this.audit.record(
        'system',
        'demo_reset',
        'demo',
        'reset',
        { origin },
        next,
      );

      // profiles no se vacía: el vendedor de demo ya existe.
      const { data: sellers, error: sellerError } = await db
        .from('profiles')
        .select('user_id')
        .eq('role', 'seller')
        .limit(1);
      if (sellerError) throw new Error(sellerError.message);

      const seed = generateSeed(new Date(), Math.random, {
        sellerId:
          (sellers as { user_id: string }[] | null)?.[0]?.user_id ?? null,
        epoch: next,
      });
      for (const table of INSERT_ORDER) {
        const rows = seed[table] as object[];
        for (let i = 0; i < rows.length; i += BATCH_SIZE) {
          const { error } = await db
            .from(table)
            .insert(rows.slice(i, i + BATCH_SIZE));
          if (error) throw new Error(`${table}: ${error.message}`);
        }
      }
      // Los 3 PDF de muestra quedan en caché: la demo anda sin cupo ni API.
      const { error: cacheError } = await db.from('extraction_cache').insert(
        SAMPLE_RESULTS.map((s) => ({ sha256: s.sha256, result: s.result, epoch: next })),
      );
      if (cacheError) throw new Error(`extraction_cache: ${cacheError.message}`);
    } finally {
      this.running = false;
    }
  }
}
