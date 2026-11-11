import { BadRequestException, Injectable } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { EpochService } from '../common/epoch.service';
import { AuthUser } from '../common/roles.decorator';
import { dataClient } from '../common/supabase';
import { FlagModule } from './flags';
import {
  REVERT_AFTER_MS,
  Thresholds,
  resolveActive,
  validateThresholds,
} from './rules';

export interface ActiveRules {
  version: number;
  thresholds: Thresholds;
  isDefault: boolean;
  revertAt: string | null;
}

export interface FlagState {
  module: FlagModule;
  enabled: boolean;
  revertAt: string | null;
}

interface RuleVersion {
  id: string;
  version: number;
  thresholds: Thresholds;
  isDefault: boolean;
  revertAt: Date | null;
}

@Injectable()
export class GovernanceService {
  constructor(
    private readonly epoch: EpochService,
    private readonly audit: AuditService,
  ) {}

  // Versiones publicadas, la más nueva primero.
  private async publishedVersions(): Promise<RuleVersion[]> {
    const { data, error } = await dataClient()
      .from('rule_versions')
      .select('id, version, thresholds, is_default, revert_at')
      .eq('status', 'published')
      .order('version', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map((r) => ({
      id: r.id,
      version: r.version,
      thresholds: r.thresholds as Thresholds,
      isDefault: r.is_default,
      revertAt: r.revert_at ? new Date(r.revert_at) : null,
    }));
  }

  // Reversión perezosa: si la versión vigente venció, se retira (una sola vez) y rige la de por defecto.
  async activeRules(): Promise<ActiveRules> {
    const rows = await this.publishedVersions();
    const fallback = rows.find((r) => r.isDefault);
    if (!fallback) throw new Error('No hay una versión de reglas por defecto');
    const current = rows[0];
    const active = resolveActive(current, fallback, new Date());
    if (active !== current) {
      // Retirar la vencida la deja fuera de las publicadas; la condición de estado evita registrar dos veces.
      const { data, error } = await dataClient()
        .from('rule_versions')
        .update({ status: 'draft' })
        .eq('id', current.id)
        .eq('status', 'published')
        .select('id');
      if (error) throw new Error(error.message);
      if (data && data.length > 0) {
        await this.audit.record(
          'sistema',
          'rules_reverted',
          'rule_version',
          String(current.version),
          { from: current.version, to: fallback.version },
        );
      }
    }
    return {
      version: active.version,
      thresholds: active.thresholds,
      isDefault: active.isDefault,
      revertAt: active.revertAt ? active.revertAt.toISOString() : null,
    };
  }

  async publish(t: Thresholds, actor: AuthUser): Promise<ActiveRules> {
    const errors = validateThresholds(t);
    if (errors) throw new BadRequestException(errors);
    const db = dataClient();
    const { data: last, error: lastError } = await db
      .from('rule_versions')
      .select('version')
      .order('version', { ascending: false })
      .limit(1);
    if (lastError) throw new Error(lastError.message);
    const version = (last?.[0]?.version ?? 0) + 1;
    const now = new Date();
    const revertAt = new Date(now.getTime() + REVERT_AFTER_MS);
    // Se copian solo los campos conocidos: el cuerpo viene del cliente.
    const thresholds: Thresholds = {
      autoMaxAmount: t.autoMaxAmount,
      autoMinScore: t.autoMinScore,
      autoMinCnpjAgeYears: t.autoMinCnpjAgeYears,
      autoMaxOpenDebt: t.autoMaxOpenDebt,
      analystMaxAmount: t.analystMaxAmount,
      analystMinScore: t.analystMinScore,
    };
    const { error } = await db.from('rule_versions').insert({
      version,
      status: 'published',
      thresholds,
      published_by: actor.id,
      published_at: now.toISOString(),
      revert_at: revertAt.toISOString(),
      is_default: false,
      epoch: await this.epoch.current(),
    });
    if (error) throw new Error(error.message);
    await this.audit.record(
      actor.id,
      'rules_published',
      'rule_version',
      String(version),
      { thresholds, revertAt: revertAt.toISOString() },
    );
    return {
      version,
      thresholds,
      isDefault: false,
      revertAt: revertAt.toISOString(),
    };
  }

  // Estado de los flags; los apagados que vencieron vuelven a encendido (una sola vez).
  async flags(): Promise<FlagState[]> {
    const db = dataClient();
    const { data, error } = await db
      .from('flags')
      .select('module, enabled, revert_at');
    if (error) throw new Error(error.message);
    const now = new Date();
    const states: FlagState[] = [];
    for (const f of data ?? []) {
      if (f.revert_at && now >= new Date(f.revert_at)) {
        const { data: done, error: updError } = await db
          .from('flags')
          .update({ enabled: true, revert_at: null, changed_by: null })
          .eq('module', f.module)
          .eq('revert_at', f.revert_at)
          .select('module');
        if (updError) throw new Error(updError.message);
        if (done && done.length > 0) {
          await this.audit.record('sistema', 'flag_reverted', 'flag', f.module, {
            enabled: true,
          });
        }
        states.push({ module: f.module, enabled: true, revertAt: null });
      } else {
        states.push({
          module: f.module,
          enabled: f.enabled,
          revertAt: f.revert_at ?? null,
        });
      }
    }
    return states;
  }

  async isEnabled(module: FlagModule): Promise<boolean> {
    const flag = (await this.flags()).find((f) => f.module === module);
    // Sin fila, el módulo está en su valor por defecto: encendido.
    return flag ? flag.enabled : true;
  }

  // El estado por defecto es encendido: apagar arma la cuenta regresiva, encender la limpia.
  async setFlag(
    module: FlagModule,
    enabled: boolean,
    actor: AuthUser,
  ): Promise<FlagState> {
    const revertAt = enabled
      ? null
      : new Date(Date.now() + REVERT_AFTER_MS).toISOString();
    const { error } = await dataClient()
      .from('flags')
      .upsert({
        module,
        enabled,
        changed_by: actor.id,
        revert_at: revertAt,
        epoch: await this.epoch.current(),
      });
    if (error) throw new Error(error.message);
    await this.audit.record(actor.id, 'flag_changed', 'flag', module, {
      enabled,
      revertAt,
    });
    return { module, enabled, revertAt };
  }
}
