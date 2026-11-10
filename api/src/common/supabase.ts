import { createClient, SupabaseClient } from '@supabase/supabase-js';

// Lee una variable de entorno obligatoria; falla temprano si falta.
function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Falta la variable de entorno ${name}`);
  return value;
}

// Cliente de datos: service key, sin sesión. Nunca se usa para login ni getUser,
// porque eso reemplazaría la service key por el token del usuario.
export function dataClient(): SupabaseClient {
  return createClient(
    requireEnv('SUPABASE_URL'),
    requireEnv('SUPABASE_SERVICE_KEY'),
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
}

// Cliente de autenticación: anon key, solo para auth.getUser(token).
export function authClient(): SupabaseClient {
  return createClient(
    requireEnv('SUPABASE_URL'),
    requireEnv('SUPABASE_ANON_KEY'),
    {
      auth: { persistSession: false, autoRefreshToken: false },
    },
  );
}
