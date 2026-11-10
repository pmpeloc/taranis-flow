import { createClient } from '@supabase/supabase-js';
import { authClient, dataClient } from './supabase';

jest.mock('@supabase/supabase-js', () => ({
  createClient: jest.fn(() => ({})),
}));

describe('clientes de supabase', () => {
  beforeEach(() => {
    (createClient as jest.Mock).mockClear();
    process.env.SUPABASE_URL = 'https://x.supabase.co';
    process.env.SUPABASE_SERVICE_KEY = 'service-key';
    process.env.SUPABASE_ANON_KEY = 'anon-key';
  });

  it('dataClient usa la service key sin sesión persistente', () => {
    dataClient();
    expect(createClient).toHaveBeenCalledWith(
      'https://x.supabase.co',
      'service-key',
      {
        auth: { persistSession: false, autoRefreshToken: false },
      },
    );
  });

  it('authClient usa la anon key', () => {
    authClient();
    expect((createClient as jest.Mock).mock.calls[0].slice(0, 2)).toEqual([
      'https://x.supabase.co',
      'anon-key',
    ]);
  });

  it('devuelve instancias distintas, nunca compartidas', () => {
    expect(dataClient()).not.toBe(authClient());
    expect(dataClient()).not.toBe(dataClient());
  });

  it('falla si falta una variable de entorno', () => {
    delete process.env.SUPABASE_SERVICE_KEY;
    expect(() => dataClient()).toThrow('SUPABASE_SERVICE_KEY');
  });
});
