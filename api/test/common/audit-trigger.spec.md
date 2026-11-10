# Checklist manual: trigger `audit_log_immutable` y `truncate_demo_data()`

Correr en el SQL Editor de Supabase (después de aplicar `0001_schema.sql`).

- [ ] `insert into audit_log (actor, action, entity, epoch) values ('test', 'a', 'x', 1);`
- [ ] `update audit_log set action = 'x';` falla con `audit_log es inmutable`.
- [ ] `delete from audit_log;` falla con `audit_log es inmutable`.
- [ ] `select truncate_demo_data();` funciona y deja `audit_log` vacío.
- [ ] `profiles` no se vacía con `truncate_demo_data()`.
- [ ] Con la anon key, `POST /rest/v1/rpc/truncate_demo_data` responde permission denied (401/403), nunca ejecuta.
