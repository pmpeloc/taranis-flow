# Taranis Flow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Sistema funcional del circuito pedido → crédito → facturación → despacho → cobro de Taranis Black, con roles de demo de un clic, para que los jueces del Challenge ONE G11 lo verifiquen en minutos.

**Architecture:** Un repo `taranis-flow` con dos carpetas: `api/` (NestJS, monolito modular, un módulo por bloque, Supabase vía `supabase-js` con clave de servicio) y `app/` (Next.js App Router + Tailwind, login con Supabase Auth y llamadas a la API con el JWT). La lógica de negocio vive en funciones puras testeadas (CNPJ, flete, motor de crédito, conciliación, reversión a 30 min, generador de seed); los servicios Nest las orquestan contra Supabase.

**Tech Stack:** Node 26.13.0 (`.nvmrc`), NestJS 11, Next.js 16 + React 19 + Tailwind 4, Supabase (Postgres + Auth), `@supabase/supabase-js`, `@anthropic-ai/sdk` (modelo `claude-haiku-5-5`), `pdf-lib` (conteo de páginas y PDFs de ejemplo), Jest (api), Playwright (app e2e). Deploy: Railway (api), Vercel (app).

**Spec:** `oracle-ai/taranis-black/docs/2026-11-10-taranis-flow-design.md` (leer entero antes de empezar; las secciones 5 y 8 fijan el comportamiento).

## Global Constraints

- Código, archivos, funciones y tipos en inglés; comentarios en español; copy de UI en español; carpetas de rutas visibles en la URL en español (`/pedidos`, `/bandeja`, `/tablero`…).
- Mobile y desktop en todas las pantallas (probar 390 px y 1440 px).
- Moneda USD en toda la UI, como el kit.
- Pie de cada pantalla: «Prototipo con datos sintéticos — Challenge ONE G11» + link al informe `https://docs.google.com/document/d/15J4mLng5qFd0oEkv2TDyyXN7guSCJk6K5mBLehfpXlc/edit`.
- La máquina **nunca rechaza** un crédito: el resultado del motor es solo `auto_approved | analyst | manager`; `rejected` solo lo produce una persona con justificación no vacía.
- C1 no usa LLM. La única llamada a IA es la extracción de PDF (C2).
- Claves (`SUPABASE_SERVICE_KEY`, `ANTHROPIC_API_KEY`) solo en la API. El navegador usa solo la anon key para Auth.
- Dos clientes de Supabase separados en la API: uno solo para verificar tokens y otro, con clave de servicio, para datos (no compartir: un `auth.getUser`/login sobre el cliente de datos pisa la clave de servicio).
- Ningún dato real: clientes, CNPJ, montos y extractos son sintéticos.
- Cifras de línea base y metas tal cual el informe: crédito 48 h → meta 4 h; ciclo > 5 días hábiles → meta 24 h; CIF garantizado > USD 35.000 en capitales Sur/Sudeste.
- Cada fase de construcción con IA se registra en `oracle-ai/taranis-black/evidencias/bitacora.md` (lineamiento obligatorio de Alura).

## Review Focus

1. **Dos jueces a la vez:** uno publica una matriz o apaga C1 mientras otro recorre; lo esperado es que el cambio se vea y vuelva solo a los 30 min, y que el botón "Restablecer demo" deje todo como al principio. → test en Task 4 (`resolveActive`) y Task 13 (e2e reset).
2. **PDF que no es una propuesta o es enorme** (foto, 10 páginas, 15 MB, texto vacío): mensaje claro y vuelta al formulario, sin error 500 ni gasto. → tests en Task 9.
3. **Matriz absurda** (monto negativo, score 5000, tramo automático sin tope): rechazada con mensaje por campo. → test en Task 4.
4. **Rechazo sin justificación o doble aprobación del mismo pedido** (doble clic, dos pestañas): rechazo exige texto; la segunda decisión devuelve 409. → tests en Task 6.
5. **Extracto con pago duplicado o parcial**: nunca se marca conciliado un boleto dos veces ni se manda recordatorio a quien pagó. → tests en Task 10.

---

## File Structure

```
taranis-flow/
  .nvmrc  README.md  .gitignore
  supabase/migrations/0001_schema.sql        # tablas, enums, trigger de auditoría, función truncate_demo_data
  api/
    src/main.ts  src/app.module.ts
    src/common/supabase.ts                   # dataClient (service) y authClient (verificación)
    src/common/auth.guard.ts  src/common/roles.decorator.ts
    src/audit/        audit.service.ts  audit.controller.ts
    src/governance/   rules.ts (puro)  flags.ts (puro)  governance.service.ts  governance.controller.ts
    src/orders/       cnpj.ts  freight.ts  order-validation.ts (puros)  orders.service.ts  orders.controller.ts
    src/credit/       credit-engine.ts (puro)  credit.service.ts
    src/approvals/    approvals.service.ts  approvals.controller.ts
    src/fulfillment/  billing.ts (puro)  fulfillment.service.ts  fulfillment.controller.ts
    src/extraction/   extraction.service.ts  extraction.controller.ts  limits.ts (puro)
    src/reconciliation/ matcher.ts (puro)  reconciliation.service.ts  reconciliation.controller.ts
    src/metrics/      metrics.ts (puro)  metrics.service.ts  metrics.controller.ts
    src/demo/         seed-data.ts  seed-generator.ts (puro)  demo.service.ts  demo.controller.ts
    scripts/make-sample-pdfs.ts
    test/**/*.spec.ts
  app/
    src/app/ingresar/page.tsx  src/app/pedidos/…  src/app/bandeja/…  src/app/despacho/…
    src/app/conciliacion/…  src/app/tablero/…  src/app/gobernanza/…  src/app/auditoria/…
    src/lib/api.ts  src/lib/supabase.ts  src/lib/demo-users.ts
    src/components/Shell.tsx  Guide.tsx  Footer.tsx
    public/demo/*.pdf  public/demo/extracto-demo.csv
    e2e/*.spec.ts
```

Tipos compartidos: se definen en `api/src/**` y la app los replica a mano en `app/src/lib/types.ts` (contrato REST explícito).

---

### Task 0: Repo, migración y clientes de Supabase

**Files:** Create `taranis-flow/{.nvmrc,.gitignore,README.md}`, `supabase/migrations/0001_schema.sql`, `api/` (Nest scaffold), `api/src/common/supabase.ts`, `api/test/common/audit-trigger.spec.md` (checklist manual).

**Interfaces — Produces:**
- Enums SQL: `role` = `seller|analyst|manager|warehouse|director`; `order_status` = `pending_price_approval|analyst_review|manager_review|approved|rejected|invoiced|dispatched`; `stage` = `capture|credit|human_approval|billing|dispatch`.
- Tablas (todas con `epoch int not null` = época de demo): `profiles(user_id uuid pk, role, display_name)`, `clients(id, name, cnpj, state_registration, region, city, is_capital bool, cnpj_age_years numeric, score int, open_debt numeric)`, `products(id, code, name, line, variant, unit_price numeric)`, `rule_versions(id, version int, status draft|published, thresholds jsonb, published_by, published_at, revert_at timestamptz null, is_default bool)`, `flags(module text pk, enabled bool, changed_by, revert_at)`, `orders(id, number text unique, client_id, seller_id, status, source form|pdf, payment_terms, freight_mode CIF|FOB|shared, total numeric, simulated bool, pilot bool not null default false, created_at)`, `order_items(order_id, product_id, qty, unit_price, off_table bool)`, `stage_events(order_id, stage, entered_at, left_at)`, `credit_decisions(order_id, rule_version int, inputs jsonb, outcome, explanation)`, `approvals(order_id, role, decided_by, decision approved|rejected, justification, decided_at)`, `invoices(id, order_id, number, amount)`, `boletos(id, invoice_id, number, due_date, amount, status open|paid|partial)`, `dispatch_orders(order_id, freight_mode, released_at, dispatched_at)`, `bank_transactions(id, date, amount, reference, payer_cnpj)`, `matches(transaction_id, boleto_id, kind exact|manual)`, `outbox(id, kind, to_ref, body, created_at)`, `audit_log(id bigserial, at, actor, action, entity, entity_id, data jsonb)`, `extraction_cache(sha256 pk, result jsonb)`, `usage(ip, day date, count)`.
- Trigger `audit_log_immutable` BEFORE UPDATE OR DELETE → `raise exception 'audit_log es inmutable'` salvo `current_setting('app.reset', true) = 'on'`.
- Función `truncate_demo_data()` SECURITY DEFINER: `set local app.reset = 'on'` y `truncate` de todas las tablas de datos (no `profiles`).
- `dataClient()` (service key) y `authClient()` (anon key, solo `auth.getUser`), en `api/src/common/supabase.ts`.

- [ ] **Step 1:** `git init` en `oracle-ai/taranis-black/taranis-flow/`, `.nvmrc` = `26.13.0`, Nest scaffold en `api/` (`nest new api --skip-git --package-manager npm`), copiar el spec y este plan a `docs/`.
- [ ] **Step 2:** Escribir `0001_schema.sql` con lo de arriba. Misael crea el proyecto Supabase `taranis-flow` (paso manual: dejar instrucciones en README) y corre la migración en el SQL Editor; agregar `ALTER DEFAULT PRIVILEGES` y `grant` a `service_role` (hallazgo previo de Pulpo: tablas creadas por SQL crudo no heredan permisos).
- [ ] **Step 3:** Verificación manual documentada en README: `update audit_log set action='x'` falla con «audit_log es inmutable»; `select truncate_demo_data()` funciona.
- [ ] **Step 4:** Commit `chore: repo, esquema y clientes de supabase`.

### Task 1: Auth, roles y usuarios de demo

**Files:** Create `api/src/common/auth.guard.ts`, `roles.decorator.ts`, `api/src/demo/seed-data.ts` (usuarios), `app/src/lib/{supabase.ts,api.ts,demo-users.ts}`, `app/src/app/ingresar/page.tsx`, `app/src/components/{Shell.tsx,Footer.tsx}`; Test `api/test/common/auth.guard.spec.ts`, `app/e2e/login.spec.ts`.

**Interfaces — Produces:** `@Roles(...roles: Role[])`; `req.user = { id: string; role: Role; name: string }`; `DEMO_USERS: { role: Role; email: string; password: string; label: string }[]` con emails `vendedor@taranis.demo`, `analista@taranis.demo`, `gerente@taranis.demo`, `cd@taranis.demo`, `directora@taranis.demo` y contraseña común `Taranis-2026` (visible en pantalla: es demo); `apiFetch<T>(path, init?)` en la app agrega `Authorization: Bearer <jwt>`.

- [ ] **Step 1:** Test del guard: sin token → 401; token válido de un `seller` en ruta `@Roles('manager')` → 403; `manager` → pasa con `req.user.role === 'manager'`. (Mockear `authClient().auth.getUser` y la lectura de `profiles`.)
- [ ] **Step 2:** Correr → FAIL. **Step 3:** Implementar guard y decorador. **Step 4:** PASS.
- [ ] **Step 5:** Página `/ingresar`: tarjetas por rol con email y contraseña visibles y botón «Entrar como <rol>» que hace `signInWithPassword` y redirige a la home del rol (`seller→/pedidos`, `analyst→/bandeja`, `manager→/bandeja`, `warehouse→/despacho`, `director→/tablero`); aviso «Demo compartida: lo que cambies lo ven otros jueces; se restablece sola cada día y con el botón». `Shell` con navegación según rol y `Footer` con el texto de Global Constraints.
- [ ] **Step 6:** e2e `login.spec.ts`: cada uno de los 5 botones lleva a su home; en 390 px no hay scroll horizontal.
- [ ] **Step 7:** Commit `feat: auth por rol y acceso de demo con un clic`.

### Task 2: Auditoría

**Files:** Create `api/src/audit/{audit.service.ts,audit.controller.ts}`, `app/src/app/auditoria/page.tsx`; Test `api/test/audit/audit.service.spec.ts`.

**Interfaces — Produces:** `AuditService.record(actor: string, action: AuditAction, entity: string, entityId: string, data?: object): Promise<void>`; `AuditAction` = `'order_submitted'|'fields_confirmed'|'credit_decided'|'approval_decided'|'price_approved'|'invoice_created'|'dispatched'|'reconciled'|'rules_published'|'rules_reverted'|'flag_changed'|'flag_reverted'|'demo_reset'`. `GET /audit?entityId=` (director, analyst). `DELETE /audit/:id` (director) intenta borrar y devuelve **409** con `{ message: 'El registro de auditoría es inmutable' }` cuando la base lo impide.

- [ ] Steps TDD: test de `record` (inserta con `epoch` actual) y del 409 (mock del error de Postgres con texto «inmutable»); implementar; página `/auditoria` con filtro por pedido y el texto «No hay forma de editar o borrar entradas: lo impide la base de datos»; commit `feat: auditoría inmutable`.

### Task 3: Seed y reinicio de demo

**Files:** Create `api/src/demo/{seed-data.ts,seed-generator.ts,demo.service.ts,demo.controller.ts}`; Test `api/test/demo/seed-generator.spec.ts`.

**Interfaces — Produces:** `generateSeed(now: Date, rng: () => number): SeedData` (puro, con RNG inyectable); `DemoService.reset(origin: 'button'|'daily'): Promise<void>` → `truncate_demo_data()`, incrementa `epoch`, inserta seed y registra `demo_reset` como primera entrada. `POST /demo/reset` público, máximo 1 por minuto (429). Cron diario 06:00 UTC con `@nestjs/schedule`.

Datos fijos (`seed-data.ts`): productos del catálogo 01 con precios exactos — ErgoPro Executive 3490, Specialist 2490, Core 1890 (con variantes de color `negro` y `gris` como productos distintos), SmartDesk Pro Dual 160 4800, Studio 140 3600, Compact 120 2700, Silence Quad 28000, Duo 21000, Solo 14500; los 20 clientes con los nombres de empresa del kit 02, CNPJ sintéticos válidos, región/ciudad, `is_capital`, antigüedad, score y deuda repartidos para cubrir los tres tramos de la matriz por defecto.

- [ ] **Step 1:** Tests de `generateSeed`: (a) historial «antes» de 6 meses con 180-220 pedidos/mes, `simulated=true`, mediana de etapa `credit + human_approval` entre 40 y 56 h y ciclo mediano > 5 días hábiles; (b) 4 semanas de «piloto simulado» (`simulated=true`, `pilot=true` en `orders`) con mediana de crédito entre 18 y 30 h (escenario esperado: mejora parcial, **no** ≤ 4 h); (c) al menos 3 pedidos en cada estado vivo (`analyst_review`, `manager_review`, `approved`, `invoiced`); (d) extracto con ≥ 1 coincidencia exacta, 1 parcial, 1 diferencia de monto, 1 pago duplicado; (e) mismo `rng` → mismo resultado.
- [ ] Steps 2-4: FAIL → implementar → PASS.
- [ ] **Step 5:** `DemoService.reset` + controller + cron; test con mocks: llama `truncate_demo_data`, después inserta, y la primera auditoría es `demo_reset` con `data.origin`.
- [ ] **Step 6:** Commit `feat: seed sintético y reinicio de demo`.

### Task 4: Gobernanza — matriz versionada y botón de apagado

**Files:** Create `api/src/governance/{rules.ts,flags.ts,governance.service.ts,governance.controller.ts}`, `app/src/app/gobernanza/page.tsx`; Test `api/test/governance/{rules.spec.ts,flags.spec.ts}`.

**Interfaces — Produces:**
- `type Thresholds = { autoMaxAmount: number; autoMinScore: number; autoMinCnpjAgeYears: number; autoMaxOpenDebt: number; analystMaxAmount: number; analystMinScore: number }`.
- `DEFAULT_THRESHOLDS: Thresholds = { autoMaxAmount: 50000, autoMinScore: 700, autoMinCnpjAgeYears: 2, autoMaxOpenDebt: 0, analystMaxAmount: 150000, analystMinScore: 600 }` (decisión de construcción; coherente con el catálogo: 30/60/90 exige CNPJ > 2 años).
- `validateThresholds(t: Thresholds): Record<keyof Thresholds, string> | null` — montos entre 0 y 1.000.000, scores entre 300 y 1000, antigüedad 0-50, `autoMaxAmount <= analystMaxAmount`, `autoMinScore >= analystMinScore`.
- `resolveActive<T extends { revertAt: Date | null; isDefault: boolean }>(current: T, fallback: T, now: Date): T` — si `current` no es default y `now >= revertAt`, devuelve `fallback`.
- `REVERT_AFTER_MS = 30 * 60 * 1000`.
- `GovernanceService.activeRules(): Promise<{ version: number; thresholds: Thresholds }>`; `publish(t: Thresholds, actor)`; `isEnabled(module: 'credit_engine'|'pdf_extraction'): Promise<boolean>`; `setFlag(module, enabled, actor)`. La reversión es perezosa (se resuelve al leer) y al revertir registra `rules_reverted` / `flag_reverted`.
- Endpoints: `GET /governance/rules`, `POST /governance/rules` (director), `GET /governance/flags`, `POST /governance/flags/:module` (director).

- [ ] Steps TDD: `validateThresholds` (casos de Review Focus 3: negativo, score 5000, auto > analyst → errores por campo; default → null); `resolveActive` (antes de 30 min → current; a los 30 min → fallback; default nunca revierte); implementar; página `/gobernanza` con formulario de umbrales, versión activa, «vuelve sola a la versión por defecto en mm:ss», y dos interruptores (motor de crédito, lectura de PDF); commit `feat: gobernanza con reversión automática`.

### Task 5: C2 — validaciones y alta de pedido por formulario

**Files:** Create `api/src/orders/{cnpj.ts,freight.ts,order-validation.ts,orders.service.ts,orders.controller.ts}`, `app/src/app/pedidos/{page.tsx,nuevo/page.tsx,[id]/page.tsx}`; Test `api/test/orders/*.spec.ts`.

**Interfaces — Produces:**
- `isValidCnpj(cnpj: string): boolean` (dígitos verificadores; acepta con o sin máscara).
- `freightMode(total: number, client: { region: Region; isCapital: boolean }): 'CIF'|'shared'` — `CIF` si `total > 35000 && isCapital && region in ['Sur','Sudeste']`, si no `shared`.
- `validateOrder(input: OrderInput, catalog: Product[], client: Client): ValidationResult` con `OrderInput = { clientId: string; items: { productId: string; qty: number; unitPrice: number }[]; paymentTerms: '30'|'30/60/90'|'card'; source: 'form'|'pdf' }` y `ValidationResult = { ok: boolean; errors: { field: string; message: string }[]; offTableItems: string[]; total: number; freight: 'CIF'|'shared' }`. Errores: CNPJ inválido, IE vacía, producto inexistente, qty < 1, `30/60/90` con `cnpjAgeYears < 2`.
- `OrdersService.submit(input, seller): Promise<{ id: string; status: OrderStatus }>` — si hay `offTableItems` → `pending_price_approval`; si no, llama a `CreditService.evaluate(orderId)` (lo implementa la Task 6: en esta task se inyecta con un stub que deja el pedido en `manager_review`, y los tests lo mockean). Registra stage `capture` y auditoría `order_submitted`.
- Endpoints: `POST /orders` (seller), `GET /orders` (seller: los suyos; resto: todos), `GET /orders/:id` (detalle + timeline de etapas + auditoría del pedido).

- [ ] Steps TDD (CNPJ válido/ inválido/ con máscara; flete: 36.000 en capital Sudeste → CIF, 36.000 en Nordeste → shared, 35.000 exacto → shared; `validateOrder` con cada error y con precio fuera de tabla); implementar; páginas: lista de pedidos con estado, formulario (cliente, productos con precio de tabla prellenado, condición de pago; muestra flete calculado y errores por campo), detalle con línea de tiempo; commit `feat: alta de pedido validada (C2)`.

### Task 6: C1 — motor de crédito, bandejas y aprobación de precios

**Files:** Create `api/src/credit/{credit-engine.ts,credit.service.ts}`, `api/src/approvals/{approvals.service.ts,approvals.controller.ts}`, `app/src/app/bandeja/page.tsx`; Test `api/test/credit/credit-engine.spec.ts`, `api/test/approvals/approvals.service.spec.ts`.

**Interfaces — Consumes:** `GovernanceService.activeRules()`, `isEnabled('credit_engine')`, `AuditService.record`.
**Produces:**
- `evaluateCredit(input: { amount: number; score: number; cnpjAgeYears: number; openDebt: number }, t: Thresholds, version: number): { outcome: 'auto_approved'|'analyst'|'manager'; rule: string; explanation: string }` — auto si cumple los 4 umbrales `auto*`; si no, `analyst` si `amount <= analystMaxAmount && score >= analystMinScore`; si no, `manager`. `explanation` determinista, por ejemplo `"Versión 3 — tramo automático: monto 12.000 ≤ 50.000, score 720 ≥ 700, CNPJ 6 años ≥ 2, deuda 0 ≤ 0"`.
- `CreditService.evaluate(orderId)`: si `credit_engine` apagado → `manager` con explicación «Motor apagado: aprobación manual». Guarda `credit_decisions`, mueve el estado, stages `credit`/`human_approval`, auditoría `credit_decided`.
- `ApprovalsService.decide(orderId, user, decision: 'approved'|'rejected', justification: string)`: valida rol (`analyst` para `analyst_review`, `manager` para `manager_review`); `rejected` exige `justification.trim().length >= 10`; si el pedido ya no está en revisión → `ConflictException` (409). Aprobado → `FulfillmentService.invoice(orderId)` (Task 7).
- `ApprovalsService.approvePrice(orderId, user)` (analyst) → sigue a `CreditService.evaluate`.
- Endpoints: `GET /inbox` (según rol, con `waitingHours` y `overSla` = `waitingHours > 4`), `POST /orders/:id/decision`, `POST /orders/:id/price-approval`.

- [ ] Steps TDD: tabla de casos del motor (justo en el borde de cada umbral, deuda > 0 → no auto, score 650 y 100.000 → analyst, 200.000 → manager); **el tipo de `outcome` no incluye `rejected`** (test de tipo con `// @ts-expect-error`); motor apagado → manager; `decide` sin justificación → 400; segunda decisión → 409 (Review Focus 4); implementar; página `/bandeja` con tarjetas por pedido (cliente, monto, explicación del motor, horas de espera en rojo si > 4 h) y botones aprobar/rechazar (rechazar abre campo de justificación obligatorio); commit `feat: motor de reglas de crédito y bandejas (C1)`.

### Task 7: Facturación y despacho

**Files:** Create `api/src/fulfillment/{billing.ts,fulfillment.service.ts,fulfillment.controller.ts}`, `app/src/app/despacho/page.tsx`; Test `api/test/fulfillment/billing.spec.ts`.

**Interfaces — Produces:** `buildBoletos(total: number, terms: '30'|'30/60/90'|'card', issuedAt: Date): { number: string; dueDate: Date; amount: number }[]` (30 → 1 boleto a 30 días; 30/60/90 → 3 boletos que suman exacto el total, el último absorbe el redondeo; card → []); `FulfillmentService.invoice(orderId)` → factura simulada + boletos + `dispatch_orders` con el flete ya calculado, estado `invoiced`, stages `billing`; `dispatch(orderId, user)` (warehouse) → `dispatched`, stage `dispatch`. Endpoints `GET /dispatch`, `POST /dispatch/:orderId`.

- [ ] Steps TDD (suma exacta de 3 boletos con total no divisible por 3; card sin boletos); implementar; página `/despacho` (lista de órdenes liberadas con flete CIF/compartido y botón «Marcar despachado»); commit `feat: facturación simulada y despacho`.

### Task 8: Tablero

**Files:** Create `api/src/metrics/{metrics.ts,metrics.service.ts,metrics.controller.ts}`, `app/src/app/tablero/page.tsx`; Test `api/test/metrics/metrics.spec.ts`.

**Interfaces — Produces:** `summarize(orders: OrderWithStages[], now: Date): { segment: 'baseline'|'pilot'|'live'; medianCreditHours: number; medianCycleBusinessDays: number; autoApprovedPct: number; stuckByStage: Record<Stage, number> }[]` — `baseline` = `simulated && !pilot`, `pilot` = `simulated && pilot`, `live` = `!simulated`. Días hábiles = lunes a viernes. `GET /metrics` (director).

- [ ] Steps TDD (mediana con cantidad par/impar; días hábiles saltando fin de semana; segmentación correcta); implementar; página `/tablero` con tres columnas «Antes (línea base)», «Piloto simulado», «En vivo», metas visibles (4 h; 24 h), pedidos trabados por etapa y la leyenda «Datos sintéticos»; commit `feat: tablero de tiempos por etapa`.

### Task 9: C2 — pedido desde PDF con IA

**Files:** Create `api/src/extraction/{limits.ts,extraction.service.ts,extraction.controller.ts}`, `api/scripts/make-sample-pdfs.ts`, `app/public/demo/propuesta-{1,2,3}.pdf`, tab «Desde PDF» en `app/src/app/pedidos/nuevo/page.tsx`; Test `api/test/extraction/*.spec.ts`.

**Interfaces — Produces:**
- `checkUpload(file: { size: number; mime: string; pages: number }): string | null` — error si no es PDF, `size > 2 * 1024 * 1024` o `pages > 3`.
- `ExtractionService.extract(buffer: Buffer, ip: string): Promise<ExtractedOrder>` con `ExtractedOrder = { looksLikeProposal: boolean; client: Field<string>; cnpj: Field<string>; items: { code: Field<string>; qty: Field<number>; unitPrice: Field<number> }[]; paymentTerms: Field<string> }` y `Field<T> = { value: T | null; confidence: 'high'|'low'; mismatch?: string }`. Orden: (1) `checkUpload`; (2) `sha256` en `extraction_cache` → devuelve sin llamar a la API; (3) `isEnabled('pdf_extraction')`; (4) cupo por IP: 10 por día (429 «Llegaste al límite diario de lecturas de PDF de la demo»); (5) Claude `claude-haiku-5-5` con el PDF como documento y salida JSON; (6) marcar `mismatch` comparando contra catálogo (código inexistente, variante distinta, precio fuera de tabla).
- `POST /extraction` (seller, multipart). El front muestra el formulario prellenado con los campos `low`/`mismatch` resaltados y **bloquea «Enviar» hasta que el vendedor confirma cada uno**; al enviar, auditoría `fields_confirmed` con los campos confirmados.
- `make-sample-pdfs.ts`: 3 propuestas sintéticas con `pdf-lib`; la 2 trae «ErgoPro Core gris» con el código de la variante negra (la trampa del doc 06). Sus resultados se precargan en `extraction_cache` desde el seed.

- [ ] Steps TDD (Review Focus 2: no PDF, 15 MB, 10 páginas → error claro sin llamar a la API; caché hit no llama a la API ni descuenta cupo; cupo 11.º → 429; `looksLikeProposal=false` → mensaje «No parece una propuesta comercial; cargá el pedido con el formulario»); implementar con el cliente de Anthropic inyectado (mock en tests); UI de confirmación; commit `feat: alta de pedido desde PDF con confirmación humana (C2)`.

### Task 10: C4 — conciliación

**Files:** Create `api/src/reconciliation/{matcher.ts,reconciliation.service.ts,reconciliation.controller.ts}`, `app/src/app/conciliacion/page.tsx`, `app/public/demo/extracto-demo.csv`; Test `api/test/reconciliation/matcher.spec.ts`.

**Interfaces — Produces:** `match(transactions: BankTx[], boletos: Boleto[]): { exact: { txId: string; boletoId: string }[]; review: { txId: string; candidateBoletoId: string | null; reason: 'partial'|'amount_diff'|'duplicate'|'no_reference' }[] }` — exacto = misma referencia de boleto, mismo CNPJ, mismo monto y boleto `open`; un boleto ya usado en `exact` no puede volver a aparecer (el segundo pago va a `review` con `duplicate`). `ReconciliationService.importCsv(csv: string)`, `resolve(txId, boletoId, user)` (analyst), `sendReminders(now)` → solo boletos `open` con `due_date < now` → `outbox` (kind `reminder`). Endpoints `POST /reconciliation/import`, `GET /reconciliation`, `POST /reconciliation/:txId/resolve`, `POST /reconciliation/reminders`.

- [ ] Steps TDD (Review Focus 5: duplicado; parcial queda `partial` y no `paid`; recordatorio nunca a boleto pagado); implementar; página `/conciliacion` con «Importar extracto de demo», conciliados, cola de revisión con candidato y botón resolver, y «Bandeja de salida (simulada)»; commit `feat: conciliación automática (C4)`.

### Task 11: Guía de recorrido y pulido de UI

**Files:** Create `app/src/components/Guide.tsx`; Modify páginas.

- [ ] **Step 1:** `Guide` plegable en todas las pantallas con 3 pasos: «1. Entrá como Vendedor y cargá un pedido (probá la propuesta-2.pdf: tiene una trampa) · 2. Entrá como Gerente o Analista y resolvé la bandeja · 3. Entrá como Directora: mirá el tablero, la auditoría y probá apagar el motor». Botón «Restablecer demo» visible en `/ingresar` y en la guía.
- [ ] **Step 2:** Revisión a 390 px y 1440 px de cada pantalla (sin scroll horizontal, tablas con scroll interno, botones ≥ 44 px).
- [ ] **Step 3:** Commit `feat: guía de recorrido`.

### Task 12: Deploy

- [ ] **Step 1:** API en Railway (raíz `api/`, variables `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `SUPABASE_ANON_KEY`, `ANTHROPIC_API_KEY`, `APP_ORIGIN` para CORS). App en Vercel (raíz `app/`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_API_URL`). Pasos que requieren a Misael (cuentas, claves, límite de gasto mensual en la consola de Anthropic) quedan como checklist en README.
- [ ] **Step 2:** Crear los 5 usuarios de demo en Supabase Auth (script `api/scripts/create-demo-users.ts` con la service key) y correr `POST /demo/reset`.
- [ ] **Step 3:** Repo público en `github.com/pmpeloc/taranis-flow`; README con link a la demo, credenciales, guía y arquitectura.

### Task 13: Verificación de punta a punta y evidencias

**Files:** Create `app/e2e/journey.spec.ts`; Modify `oracle-ai/taranis-black/evidencias/bitacora.md`, `oracle-ai/taranis-black/entrega/generador/content.json`.

- [ ] **Step 1:** e2e contra el deploy: vendedor carga pedido chico → queda `approved` automático; pedido grande → aparece en la bandeja del gerente; gerente rechaza sin justificación → error; con justificación → `rejected` y aparece en auditoría; CD despacha uno aprobado; directora apaga el motor → un pedido chico nuevo va a gerente; `POST /demo/reset` → los pedidos del recorrido desaparecen y la primera auditoría es «Demo restablecida» (Review Focus 1).
- [ ] **Step 2:** Capturas de cada rol para el anexo (`evidencias/capturas/E-011-*.jpg`).
- [ ] **Step 3:** Entradas en la bitácora (una por fase construida con Claude Code: qué se pidió, qué decidió Misael, qué se verificó).
- [ ] **Step 4:** Sumar al anexo del informe la fila «Sistema Taranis Flow» (demo, repo, credenciales) y regenerar/subir el documento (`entrega/generador/`); actualizar el Google Doc existente reemplazando su contenido o pegando la fila, sin cambiar su link.
- [ ] **Step 5:** Commit `test: recorrido de punta a punta`.
