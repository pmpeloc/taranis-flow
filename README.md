# Taranis Flow

Sistema funcional del circuito **pedido → crédito → aprobación → facturación → despacho → cobro** de Taranis Black,
la empresa ficticia del Challenge Taranis Black (ONE G11, Alura Latam, Ruta 4: Finanzas y Operaciones). El informe
del challenge dice qué haría la consultoría; este sistema lo demuestra funcionando, con datos sintéticos.

- **Demo:** https://taranis-flow.vercel.app
- **API:** https://taranis-flow-api-production.up.railway.app (`GET /health`)
- **Informe del challenge:** https://docs.google.com/document/d/15J4mLng5qFd0oEkv2TDyyXN7guSCJk6K5mBLehfpXlc/edit

## Cómo recorrerlo (5 minutos)

Entrá a la demo y elegí un rol. No hace falta crear cuenta: las credenciales están a la vista.

| Rol | Correo | Qué puede probar |
|---|---|---|
| Vendedor/a B2B | `vendedor@taranis.demo` | Cargar pedidos con el formulario o desde una propuesta en PDF que lee la IA |
| Analista financiero | `analista@taranis.demo` | Resolver la bandeja de crédito y conciliar el extracto bancario |
| Gerente financiero | `gerente@taranis.demo` | Decidir pedidos grandes y precios fuera de tabla |
| Centro de distribución | `cd@taranis.demo` | Despachar los pedidos facturados |
| Directora / Comité de IA | `directora@taranis.demo` | Tablero, auditoría, matriz de crédito y botón de apagado |

Contraseña de todos: `Taranis-2026`.

1. Entrá como Vendedor y cargá un pedido. Probá la `propuesta-2.pdf`, que tiene una trampa.
2. Entrá como Gerente o Analista y resolvé la bandeja.
3. Entrá como Directora: mirá el tablero y la auditoría, y probá apagar el motor.

La demo es compartida. El botón «Restablecer demo» (y una tarea diaria) la deja como al principio. Lo que cambia
la gobernanza vuelve solo a los 30 minutos.

## Qué demuestra

- **C1. Motor de reglas de crédito, sin IA generativa.** Con una matriz de alzada versionada aprueba solo los
  casos claros y deriva el resto a analista o gerente con la explicación. **La máquina nunca rechaza:** rechazar es
  una decisión humana y exige justificación.
- **C2. Captura estructurada del pedido.** Formulario con validaciones (CNPJ, catálogo, precios de tabla, flete CIF
  garantizado arriba de USD 35.000 en capitales Sur/Sudeste) o lectura de una propuesta en PDF con Claude Haiku. La
  IA solo extrae los datos: una persona los confirma antes de crear el pedido, y lo que contradice el catálogo queda
  marcado.
- **C4. Conciliación automática** del extracto bancario contra los boletos, con recordatorios que nunca reclaman a
  quien ya pagó.
- **Gobernanza ejecutable.** Roles, matriz publicada solo por el comité, botón de apagado por módulo y auditoría
  inmutable: la base de datos rechaza cualquier edición o borrado.
- **Tablero** de tiempos por etapa contra la línea base del informe: crédito de 48 h con meta de 4 h; ciclo de más
  de 5 días hábiles con meta de 24 h.

Integraciones con ERP, Serasa, banco, SEFAZ (NF-e) y correo: simuladas, y así lo dice la pantalla.

## Arquitectura

```
app/   Next.js 16 + React 19 + Tailwind 4 (Vercel). Login con Supabase Auth; llama a la API con el JWT.
api/   NestJS 11, monolito modular (Railway). Un módulo por bloque: orders, credit, approvals, fulfillment,
       extraction, reconciliation, governance, audit, metrics, demo.
supabase/migrations/   Esquema Postgres: auditoría inmutable por trigger, RLS en todas las tablas.
```

- La lógica de negocio vive en funciones puras con tests (CNPJ, flete, motor de crédito, conciliación, reversión a
  30 minutos, generador de datos): 198 tests en la API.
- Claves (`SUPABASE_SERVICE_KEY`, `ANTHROPIC_API_KEY`) solo en la API. El navegador usa solo la anon key, para el
  login.
- La lectura de PDF tiene techo de gasto: hasta 2 MB y 3 páginas, 10 lecturas por día por IP y 200 por día en total.
  Los tres PDF de ejemplo tienen el resultado guardado y funcionan sin IA.

## Desarrollo

Node `26.13.0` (`nvm use`).

```
cd api && npm install && npm test && npm run build
cd app && npm install && npm run build
```

Variables: `api/.env.example` y `app/.env.example`. Esquema: correr `supabase/migrations/0001_schema.sql` en el
proyecto y después `npx ts-node scripts/create-demo-users.ts` desde `api/` para crear los usuarios de demo.

Diseño y plan: `docs/design.md` y `docs/plan.md`.

---

Prototipo con datos sintéticos. Taranis Black es una empresa ficticia del challenge.
