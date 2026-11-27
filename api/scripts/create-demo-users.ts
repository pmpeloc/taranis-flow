// Crea (o actualiza) los 5 usuarios de demo en Supabase Auth y su perfil con rol.
// Uso: npx ts-node scripts/create-demo-users.ts (lee SUPABASE_URL y SUPABASE_SERVICE_KEY del entorno o de .env).
import { readFileSync, existsSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';

// Carga .env si existe, sin dependencias extra.
if (existsSync('.env')) {
  for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z_]+)=(.*)$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
  }
}

const PASSWORD = 'Taranis-2026';
const USERS = [
  { email: 'vendedor@taranis.demo', role: 'seller', name: 'Vendedor/a B2B' },
  { email: 'analista@taranis.demo', role: 'analyst', name: 'Analista financiero' },
  { email: 'gerente@taranis.demo', role: 'manager', name: 'Gerente financiero' },
  { email: 'cd@taranis.demo', role: 'warehouse', name: 'Centro de distribución' },
  { email: 'directora@taranis.demo', role: 'director', name: 'Directora / Comité de IA' },
] as const;

async function main() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_KEY;
  if (!url || !key) throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_KEY');
  const db = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: list, error: listError } = await db.auth.admin.listUsers({ perPage: 200 });
  if (listError) throw listError;

  for (const u of USERS) {
    let id = list.users.find((x) => x.email === u.email)?.id;
    if (id) {
      // Si ya existe, se deja la contraseña de demo por si alguien la cambió.
      const { error } = await db.auth.admin.updateUserById(id, { password: PASSWORD });
      if (error) throw error;
    } else {
      const { data, error } = await db.auth.admin.createUser({
        email: u.email,
        password: PASSWORD,
        email_confirm: true,
      });
      if (error) throw error;
      id = data.user.id;
    }
    const { error: profileError } = await db
      .from('profiles')
      .upsert({ user_id: id, role: u.role, display_name: u.name });
    if (profileError) throw profileError;
    console.log(`ok ${u.email} (${u.role})`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
