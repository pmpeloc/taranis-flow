import { HttpException } from '@nestjs/common';
import { dataClient } from '../common/supabase';
import { DemoController } from './demo.controller';
import { DemoService } from './demo.service';

jest.mock('../common/supabase');

describe('DemoService.reset', () => {
  function setup(previousEpoch = 4) {
    const calls: string[] = [];
    const inserted: Record<string, any[]> = {};
    const rpc = jest.fn().mockImplementation((fn: string) => {
      calls.push(`rpc:${fn}`);
      return Promise.resolve({ error: null });
    });
    const from = jest.fn().mockImplementation((table: string) => {
      if (table === 'profiles') {
        return {
          select: () => ({
            eq: () => ({
              limit: () =>
                Promise.resolve({
                  data: [{ user_id: 'seller-1' }],
                  error: null,
                }),
            }),
          }),
        };
      }
      return {
        insert: (rows: any[]) => {
          calls.push(`insert:${table}`);
          inserted[table] = [...(inserted[table] ?? []), ...rows];
          return Promise.resolve({ error: null });
        },
      };
    });
    (dataClient as jest.Mock).mockReturnValue({ rpc, from });
    const epoch = { current: jest.fn().mockResolvedValue(previousEpoch) };
    const audit = {
      record: jest.fn().mockImplementation(() => {
        calls.push('audit');
        return Promise.resolve();
      }),
    };
    return {
      service: new DemoService(epoch as any, audit as any),
      calls,
      inserted,
      audit,
      rpc,
    };
  }

  it('trunca, registra demo_reset primero con la época nueva y después inserta el seed', async () => {
    const { service, calls, inserted, audit, rpc } = setup(4);
    await service.reset('button');

    expect(rpc).toHaveBeenCalledWith('truncate_demo_data');
    expect(calls[0]).toBe('rpc:truncate_demo_data');
    expect(calls[1]).toBe('audit');
    expect(audit.record).toHaveBeenCalledWith(
      'system',
      'demo_reset',
      'demo',
      'reset',
      { origin: 'button' },
      5,
    );
    expect(calls.slice(2).every((c) => c.startsWith('insert:'))).toBe(true);
    expect(inserted.clients).toHaveLength(20);
    expect(
      inserted.orders.every((o) => o.epoch === 5 && o.seller_id === 'seller-1'),
    ).toBe(true);
  });

  it('inserta en lotes (más de una llamada para tablas grandes)', async () => {
    const { service, calls } = setup();
    await service.reset('daily');
    expect(calls.filter((c) => c === 'insert:orders').length).toBeGreaterThan(
      1,
    );
  });

  it('rechaza un segundo reinicio simultáneo', async () => {
    const { service } = setup();
    const first = service.reset('button');
    await expect(service.reset('button')).rejects.toThrow(
      'Ya hay un reinicio en curso',
    );
    await first;
  });
});

describe('DemoController', () => {
  it('limita a 1 reinicio por minuto (429)', async () => {
    const demo = { reset: jest.fn().mockResolvedValue(undefined) };
    const controller = new DemoController(demo as any);
    await expect(controller.reset()).resolves.toEqual({ ok: true });
    const second = controller.reset();
    await expect(second).rejects.toBeInstanceOf(HttpException);
    await expect(second).rejects.toMatchObject({ status: 429 });
    expect(demo.reset).toHaveBeenCalledTimes(1);
  });

  it('un reinicio fallido no consume el cupo', async () => {
    const demo = {
      reset: jest
        .fn()
        .mockRejectedValueOnce(new Error('x'))
        .mockResolvedValue(undefined),
    };
    const controller = new DemoController(demo as any);
    await expect(controller.reset()).rejects.toThrow('x');
    await expect(controller.reset()).resolves.toEqual({ ok: true });
  });
});
