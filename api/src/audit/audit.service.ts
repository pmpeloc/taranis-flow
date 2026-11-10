import { ConflictException, Injectable } from '@nestjs/common';
import { dataClient } from '../common/supabase';
import { EpochService } from '../common/epoch.service';

export type AuditAction =
  | 'order_submitted'
  | 'fields_confirmed'
  | 'credit_decided'
  | 'approval_decided'
  | 'price_approved'
  | 'invoice_created'
  | 'dispatched'
  | 'reconciled'
  | 'rules_published'
  | 'rules_reverted'
  | 'flag_changed'
  | 'flag_reverted'
  | 'demo_reset';

@Injectable()
export class AuditService {
  constructor(private readonly epoch: EpochService) {}

  async record(
    actor: string,
    action: AuditAction,
    entity: string,
    entityId: string,
    data: object = {},
    // Época explícita: solo el reinicio de la demo la fija (la auditoría quedó vacía y la época sube).
    epochOverride?: number,
  ): Promise<void> {
    const epoch = epochOverride ?? (await this.epoch.current());
    const { error } = await dataClient()
      .from('audit_log')
      .insert({ actor, action, entity, entity_id: entityId, data, epoch });
    if (error) throw new Error(error.message);
  }

  async list(entityId?: string) {
    let q: any = dataClient()
      .from('audit_log')
      .select('*')
      .order('id', { ascending: false });
    if (entityId) q = q.eq('entity_id', entityId);
    const { data, error } = await q;
    if (error) throw new Error(error.message);
    return data ?? [];
  }

  // Intenta borrar: el trigger de la base lo rechaza siempre.
  async remove(id: number): Promise<never> {
    const { error } = await dataClient().from('audit_log').delete().eq('id', id);
    if (error && /inmutable/i.test(error.message)) {
      throw new ConflictException({
        message: 'El registro de auditoría es inmutable',
      });
    }
    if (error) throw new Error(error.message);
    throw new Error('La base permitió borrar un registro de auditoría');
  }
}
