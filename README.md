# Taranis Flow

API NestJS (`api/`) y app Next.js (`app/`, tareas siguientes) para el desafío de Taranis Black. Spec en `docs/design.md`, plan en `docs/plan.md`. Node `26.13.0` (`nvm use`).

## Puesta en marcha de Supabase (pasos manuales)

- [ ] Crear el proyecto Supabase `taranis-flow`.
- [ ] En el SQL Editor, pegar y correr `supabase/migrations/0001_schema.sql`.
- [ ] Verificar el trigger y el reinicio (ver `api/test/common/audit-trigger.spec.md`):
  - `insert into audit_log (actor, action, entity, epoch) values ('t', 'a', 'x', 1);`
  - `update audit_log set action = 'x';` debe fallar con `audit_log es inmutable`.
  - `select truncate_demo_data();` debe funcionar.
  - Con la anon key, `POST /rest/v1/rpc/truncate_demo_data` debe fallar con permission denied.
- [ ] Copiar `api/.env.example` a `api/.env` y completar `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` y `SUPABASE_ANON_KEY` (Settings > API).

## Desarrollo

```
cd api && npm install && npm test && npm run build
```
