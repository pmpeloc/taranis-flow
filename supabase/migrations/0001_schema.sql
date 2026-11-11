-- Taranis Flow: esquema inicial.
-- Todas las tablas de datos llevan `epoch` (época de demo) para poder reiniciar la demo.

create type role as enum ('seller', 'analyst', 'manager', 'warehouse', 'director');
create type order_status as enum (
  'pending_price_approval', 'analyst_review', 'manager_review',
  'approved', 'rejected', 'invoiced', 'dispatched'
);
create type stage as enum ('capture', 'credit', 'human_approval', 'billing', 'dispatch');
create type rule_status as enum ('draft', 'published');
create type order_source as enum ('form', 'pdf');
create type freight_mode as enum ('CIF', 'FOB', 'shared');
create type approval_decision as enum ('approved', 'rejected');
create type boleto_status as enum ('open', 'paid', 'partial');
create type match_kind as enum ('exact', 'manual');

-- Perfiles: vinculan usuarios de Supabase Auth con su rol. No se vacía al reiniciar la demo.
create table profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role role not null,
  display_name text not null,
  epoch int not null default 0
);

create table clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  cnpj text not null,
  state_registration text,
  region text not null,
  city text not null,
  is_capital boolean not null default false,
  cnpj_age_years numeric not null default 0,
  score int not null default 0,
  open_debt numeric not null default 0,
  epoch int not null
);

create table products (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null,
  line text not null,
  variant text,
  unit_price numeric not null,
  epoch int not null
);

create table rule_versions (
  id uuid primary key default gen_random_uuid(),
  version int not null,
  status rule_status not null default 'draft',
  thresholds jsonb not null default '{}'::jsonb,
  published_by uuid references auth.users (id),
  published_at timestamptz,
  revert_at timestamptz,
  is_default boolean not null default false,
  epoch int not null
);

-- Un flag está en su valor por defecto cuando revert_at es null (no hay columna is_default).
create table flags (
  module text primary key,
  enabled boolean not null default true,
  changed_by uuid references auth.users (id),
  revert_at timestamptz,
  epoch int not null
);

create table orders (
  id uuid primary key default gen_random_uuid(),
  number text not null unique,
  client_id uuid not null references clients (id),
  seller_id uuid references auth.users (id),
  status order_status not null,
  source order_source not null,
  payment_terms text,
  freight_mode freight_mode not null default 'CIF',
  total numeric not null default 0,
  simulated boolean not null default false,
  pilot boolean not null default false,
  created_at timestamptz not null default now(),
  epoch int not null
);

create table order_items (
  order_id uuid not null references orders (id) on delete cascade,
  product_id uuid not null references products (id),
  qty int not null,
  unit_price numeric not null,
  off_table boolean not null default false,
  epoch int not null
);

create table stage_events (
  order_id uuid not null references orders (id) on delete cascade,
  stage stage not null,
  entered_at timestamptz not null default now(),
  left_at timestamptz,
  epoch int not null
);

create table credit_decisions (
  order_id uuid not null references orders (id) on delete cascade,
  rule_version int not null,
  inputs jsonb not null default '{}'::jsonb,
  outcome text not null,
  explanation text,
  epoch int not null
);

create table approvals (
  order_id uuid not null references orders (id) on delete cascade,
  role role not null,
  decided_by uuid references auth.users (id),
  decision approval_decision not null,
  justification text,
  decided_at timestamptz not null default now(),
  epoch int not null
);

create table invoices (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references orders (id) on delete cascade,
  number text not null unique,
  amount numeric not null,
  epoch int not null
);

create table boletos (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices (id) on delete cascade,
  number text not null unique,
  due_date date not null,
  amount numeric not null,
  status boleto_status not null default 'open',
  epoch int not null
);

create table dispatch_orders (
  order_id uuid primary key references orders (id) on delete cascade,
  freight_mode freight_mode not null,
  released_at timestamptz,
  dispatched_at timestamptz,
  epoch int not null
);

create table bank_transactions (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  amount numeric not null,
  reference text,
  payer_cnpj text,
  epoch int not null
);

create table matches (
  transaction_id uuid not null references bank_transactions (id) on delete cascade,
  boleto_id uuid not null references boletos (id) on delete cascade,
  kind match_kind not null,
  epoch int not null,
  primary key (transaction_id, boleto_id),
  -- Una transacción concilia contra un solo boleto como máximo.
  unique (transaction_id)
);

create table outbox (
  id uuid primary key default gen_random_uuid(),
  kind text not null,
  to_ref text not null,
  body text not null,
  created_at timestamptz not null default now(),
  epoch int not null
);

create table audit_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor text,
  action text not null,
  entity text not null,
  entity_id text,
  data jsonb,
  epoch int not null
);

create table extraction_cache (
  sha256 text primary key,
  result jsonb not null,
  epoch int not null
);

create table usage (
  ip text not null,
  day date not null,
  count int not null default 0,
  epoch int not null,
  primary key (ip, day)
);

-- audit_log es inmutable, salvo durante el reinicio de la demo (app.reset = 'on').
create function audit_log_immutable() returns trigger
language plpgsql as $$
begin
  if current_setting('app.reset', true) = 'on' then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  raise exception 'audit_log es inmutable';
end;
$$;

create trigger audit_log_immutable
  before update or delete on audit_log
  for each row execute function audit_log_immutable();

-- Vacía todas las tablas de datos (no profiles) para reiniciar la demo.
-- TRUNCATE no dispara triggers de fila, pero se fija app.reset por si se cambia a DELETE.
create function truncate_demo_data() returns void
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.reset', 'on', true);
  truncate table
    usage, extraction_cache, audit_log, outbox, matches, bank_transactions,
    dispatch_orders, boletos, invoices, approvals, credit_decisions,
    stage_events, order_items, orders, flags, rule_versions, products, clients
    restart identity cascade;
end;
$$;

-- Supabase da EXECUTE a anon y authenticated por default privileges: hay que revocarlo explícito.
revoke execute on function truncate_demo_data() from public, anon, authenticated;
revoke execute on function audit_log_immutable() from public, anon, authenticated;
grant execute on function truncate_demo_data() to service_role;

-- Permisos: las tablas creadas por SQL crudo no heredan permisos para service_role (hallazgo de Pulpo).
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant all on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant all on functions to service_role;

-- Toda la lectura/escritura pasa por la API con la service key:
-- RLS activo y sin políticas para anon/authenticated.
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;
