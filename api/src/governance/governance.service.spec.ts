import { BadRequestException } from '@nestjs/common';
import { dataClient } from '../common/supabase';
import { GovernanceService } from './governance.service';
import { DEFAULT_THRESHOLDS, REVERT_AFTER_MS } from './rules';

jest.mock('../common/supabase');

type Call = { table: string; kind: string; args: unknown[] };

// Base falsa: cada cadena se resuelve según tabla y operación (select/update/insert/upsert).
function fakeDb(results: Record<string, { data?: unknown; error?: unknown }>) {
  const calls: Call[] = [];
  const client = {
    from: (table: string) => {
      let kind = 'select';
      const builder: any = new Proxy(
        {},
        {
          get: (_t, prop: string) => {
            if (prop === 'then')
              return (resolve: (v: unknown) => void) =>
                resolve({
                  data: null,
                  error: null,
                  ...results[`${table}.${kind}`],
                });
            return (...args: unknown[]) => {
              if (['update', 'insert', 'upsert'].includes(prop)) kind = prop;
              calls.push({ table, kind: prop, args });
              return builder;
            };
          },
        },
      );
      return builder;
    },
  };
  (dataClient as jest.Mock).mockReturnValue(client);
  return calls;
}

const director = { id: 'u1', role: 'director' as const, name: 'Directora' };
const defaultRow = {
  id: 'v1',
  version: 1,
  thresholds: DEFAULT_THRESHOLDS,
  is_default: true,
  revert_at: null,
};
const future = () => new Date(Date.now() + 10 * 60 * 1000).toISOString();
const past = () => new Date(Date.now() - 1000).toISOString();

describe('GovernanceService', () => {
  const epoch = { current: jest.fn().mockResolvedValue(2) };
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const service = () => new GovernanceService(epoch as any, audit as any);
  beforeEach(() => audit.record.mockClear());

  it('activeRules devuelve la versión publicada más nueva si no venció', async () => {
    const v2 = {
      id: 'v2',
      version: 2,
      thresholds: { ...DEFAULT_THRESHOLDS, autoMaxAmount: 1 },
      is_default: false,
      revert_at: future(),
    };
    fakeDb({ 'rule_versions.select': { data: [v2, defaultRow] } });
    const r = await service().activeRules();
    expect(r.version).toBe(2);
    expect(r.isDefault).toBe(false);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('activeRules revierte una vez, persiste y registra rules_reverted', async () => {
    const v2 = {
      id: 'v2',
      version: 2,
      thresholds: DEFAULT_THRESHOLDS,
      is_default: false,
      revert_at: past(),
    };
    const calls = fakeDb({
      'rule_versions.select': { data: [v2, defaultRow] },
      'rule_versions.update': { data: [{ id: 'v2' }] },
    });
    const r = await service().activeRules();
    expect(r.version).toBe(1);
    expect(calls.some((c) => c.kind === 'update')).toBe(true);
    expect(audit.record).toHaveBeenCalledWith(
      'sistema',
      'rules_reverted',
      'rule_version',
      '2',
      expect.anything(),
    );
  });

  it('activeRules no duplica el registro si otro ya revirtió', async () => {
    const v2 = {
      id: 'v2',
      version: 2,
      thresholds: DEFAULT_THRESHOLDS,
      is_default: false,
      revert_at: past(),
    };
    fakeDb({
      'rule_versions.select': { data: [v2, defaultRow] },
      'rule_versions.update': { data: [] },
    });
    expect((await service().activeRules()).version).toBe(1);
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('publish valida y responde 400 con el mapa de errores', async () => {
    fakeDb({});
    const p = service().publish(
      { ...DEFAULT_THRESHOLDS, autoMinScore: 5000 },
      director,
    );
    await expect(p).rejects.toBeInstanceOf(BadRequestException);
    await p.catch((e) => expect(e.getResponse()).toHaveProperty('autoMinScore'));
  });

  it('publish inserta la versión siguiente con revert_at a 30 minutos y audita', async () => {
    const calls = fakeDb({ 'rule_versions.select': { data: [{ version: 4 }] } });
    const before = Date.now();
    const r = await service().publish(DEFAULT_THRESHOLDS, director);
    expect(r.version).toBe(5);
    const insert = calls.find((c) => c.kind === 'insert')!.args[0] as any;
    expect(insert).toMatchObject({
      version: 5,
      status: 'published',
      is_default: false,
      published_by: 'u1',
      epoch: 2,
    });
    expect(
      new Date(insert.revert_at).getTime() - before,
    ).toBeGreaterThanOrEqual(REVERT_AFTER_MS);
    expect(audit.record).toHaveBeenCalledWith(
      'u1',
      'rules_published',
      'rule_version',
      '5',
      expect.anything(),
    );
  });

  it('flags revierte un apagado vencido a encendido y registra flag_reverted', async () => {
    fakeDb({
      'flags.select': {
        data: [
          { module: 'credit_engine', enabled: false, revert_at: past() },
          { module: 'pdf_extraction', enabled: true, revert_at: null },
        ],
      },
      'flags.update': { data: [{ module: 'credit_engine' }] },
    });
    const flags = await service().flags();
    expect(flags.find((f) => f.module === 'credit_engine')).toMatchObject({
      enabled: true,
      revertAt: null,
    });
    expect(audit.record).toHaveBeenCalledWith(
      'sistema',
      'flag_reverted',
      'flag',
      'credit_engine',
      expect.anything(),
    );
  });

  it('isEnabled es falso mientras el apagado no venció', async () => {
    fakeDb({
      'flags.select': {
        data: [{ module: 'pdf_extraction', enabled: false, revert_at: future() }],
      },
    });
    expect(await service().isEnabled('pdf_extraction')).toBe(false);
  });

  it('setFlag apaga con cuenta regresiva y enciende sin ella', async () => {
    const calls = fakeDb({});
    const off = await service().setFlag('credit_engine', false, director);
    expect(off.revertAt).not.toBeNull();
    const on = await service().setFlag('credit_engine', true, director);
    expect(on.revertAt).toBeNull();
    const upserts = calls
      .filter((c) => c.kind === 'upsert')
      .map((c) => c.args[0] as any);
    expect(upserts[0]).toMatchObject({
      module: 'credit_engine',
      enabled: false,
      changed_by: 'u1',
    });
    expect(upserts[1].revert_at).toBeNull();
    expect(audit.record).toHaveBeenCalledWith(
      'u1',
      'flag_changed',
      'flag',
      'credit_engine',
      expect.anything(),
    );
  });
});
