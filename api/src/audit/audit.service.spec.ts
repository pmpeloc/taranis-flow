import { ConflictException } from '@nestjs/common';
import { dataClient } from '../common/supabase';
import { AuditService } from './audit.service';

jest.mock('../common/supabase');

describe('AuditService', () => {
  const epoch = { current: jest.fn().mockResolvedValue(3) };

  it('record inserta con la época actual', async () => {
    const insert = jest.fn().mockResolvedValue({ error: null });
    (dataClient as jest.Mock).mockReturnValue({ from: () => ({ insert }) });
    await new AuditService(epoch as any).record('u1', 'order_submitted', 'order', 'o1', { a: 1 });
    expect(insert).toHaveBeenCalledWith({
      actor: 'u1',
      action: 'order_submitted',
      entity: 'order',
      entity_id: 'o1',
      data: { a: 1 },
      epoch: 3,
    });
  });

  it('record usa data vacía por defecto', async () => {
    const insert = jest.fn().mockResolvedValue({ error: null });
    (dataClient as jest.Mock).mockReturnValue({ from: () => ({ insert }) });
    await new AuditService(epoch as any).record('u1', 'dispatched', 'order', 'o1');
    expect(insert.mock.calls[0][0].data).toEqual({});
  });

  it('remove responde 409 cuando la base lo impide', async () => {
    (dataClient as jest.Mock).mockReturnValue({
      from: () => ({
        delete: () => ({
          eq: () => Promise.resolve({ error: { message: 'audit_log es inmutable' } }),
        }),
      }),
    });
    const p = new AuditService(epoch as any).remove(1);
    await expect(p).rejects.toBeInstanceOf(ConflictException);
    await expect(p).rejects.toMatchObject({
      response: { message: 'El registro de auditoría es inmutable' },
    });
  });

  it('list filtra por entityId', async () => {
    const eq = jest.fn().mockReturnValue(Promise.resolve({ data: [{ id: 1 }], error: null }));
    const order = jest.fn().mockReturnValue({ eq });
    (dataClient as jest.Mock).mockReturnValue({ from: () => ({ select: () => ({ order }) }) });
    await expect(new AuditService(epoch as any).list('o1')).resolves.toEqual([{ id: 1 }]);
    expect(eq).toHaveBeenCalledWith('entity_id', 'o1');
  });
});
