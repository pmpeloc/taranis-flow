# Taranis Flow — diseño del sistema real (Challenge Taranis Black, Ruta 4)

Fecha: 2026-11-10 · Autor de las decisiones de producto: Misael Peloc · Redacción: Claude Code.
Contexto completo del challenge: `../README.md`; decisiones y cifras verificadas:
`../evidencias/decisiones-de-la-consultora.md`; informe entregable (Google Docs):
https://docs.google.com/document/d/15J4mLng5qFd0oEkv2TDyyXN7guSCJk6K5mBLehfpXlc/edit

## 1. Intención

Taranis Black (empresa ficticia del Challenge ONE G11) pierde dinero en el circuito **pedido → crédito → facturación
→ despacho → cobro**: aprobar un crédito tarda 48 h (meta 4 h), los datos de la propuesta se copian a mano al ERP, la
tabla de precios comercial no coincide con la del ERP y el cierre contable tarda 7 días (meta 2). El informe propone
una Fase 0 sin IA y tres casos: **C2** captura estructurada del pedido, **C1** motor de reglas de crédito con matriz
de alzada, **C4** conciliación automática.

Taranis Flow es **ese circuito funcionando**: el informe dice qué haría la consultoría y el sistema lo demuestra.
La política de IA del informe no queda en papel: está programada (quién decide qué, la máquina nunca rechaza un
crédito sola, trazabilidad de cada decisión, botón de apagado).

**Público:** los jueces de Alura. **Éxito:** un juez entra sin crear cuenta, recorre el circuito completo con los
roles de demo y verifica en pocos minutos que lo que dice el informe pasa de verdad. Es un sistema funcional de
punta a punta (backend, base, auth, reglas que corren), presentado como prototipo con datos sintéticos.

## 2. Objetivos

1. **Acceso sin fricción.** La pantalla de ingreso muestra las credenciales de demo, una por rol, con botones
   "Entrar como …" que completan el formulario con un clic. Autenticación real por detrás (Supabase Auth).
2. **Guía de recorrido.** Una guía corta en pantalla (3 pasos) indica qué probar con cada rol y en qué orden.
3. **Datos de demo precargados.** Pedidos en todos los estados, clientes y productos del Mock Kit, historial
   suficiente para que el tablero muestre tiempos creíbles. Ningún dato real.
4. **Restablecer la demo.** Un botón visible (y una tarea diaria) devuelve los datos al estado inicial, para que lo
   que haga un juez no rompa la demo del siguiente.
5. **El circuito completo** (sección 5), con los cuatro bloques del informe: Fase 0, C2, C1, C4.
6. **Tablero** de tiempos por etapa y pedidos trabados, contra la línea base del kit.
7. **Gobernanza ejecutable:** roles, versiones de reglas publicadas solo por el comité, registro de auditoría
   inmutable, botón de apagado por módulo.
8. **Mobile y desktop** en todas las pantallas desde el inicio (los jueces pueden abrirlo en el celular).

## 3. No objetivos

- Integración real con ERP, Serasa, banco, SEFAZ (NF-e) o correo: todo se **simula** con datos sintéticos y queda
  dicho en pantalla. Los "envíos" (avisos, recordatorios) van a una bandeja de salida visible, no se mandan.
- C3 (cobranza predictiva): fase 2 del informe; no se construye.
- Multi-tenant, alta de usuarios, recuperación de contraseña: no hacen falta para la demo.
- Landing o sitio de marketing.

## 4. Anti-objetivos (fracaso aunque funcione)

- Que la IA **decida** algo que el informe dice que decide una persona (rechazar un crédito, emitir con campos
  extraídos sin confirmar). Esto contradiría la política del informe.
- Usar IA generativa en la decisión de crédito (la política lo prohíbe; C1 es reglas).
- Que un juez tenga que crear cuenta, pedir acceso o leer un manual para entender qué probar.
- Que la demo esté rota o vacía al entrar (proyecto pausado, datos borrados por otro juez, deploy caído).
- Datos personales reales en cualquier parte.
- Cifras en pantalla que contradigan el informe (línea base, metas, umbrales).

## 5. Qué hace (por bloque)

### Roles de demo

| Rol | Qué hace en la demo |
|---|---|
| Vendedor/a B2B | Carga pedidos (formulario o PDF) y ve el estado de los suyos |
| Analista financiero | Revisa excepciones de crédito del tramo intermedio, resuelve la cola de conciliación, aprueba precios fuera de tabla |
| Gerente financiero | Bandeja de excepciones de alto monto o alto riesgo con su tiempo de espera; aprueba o rechaza con justificación |
| Centro de distribución (Joinville) | Ve las órdenes de expedición liberadas y las marca despachadas |
| Directora / Comité de IA | Tablero; auditoría; publica versiones de la matriz de alzada; usa el botón de apagado |

### Fase 0 (configuración, sin IA)

- **Matriz de alzada** versionada: tramos por monto, score, antigüedad del CNPJ y deuda abierta, con el destino de
  cada tramo (aprobación automática, analista, gerente). Se edita como borrador y la **publica el rol comité**; cada
  publicación queda en auditoría y las decisiones registran qué versión usaron.
- **Tabla de precios única** (del catálogo del kit): el formulario la usa; precio distinto = "fuera de tabla".
- **Etapas con SLA** medidas automáticamente (marca de tiempo al entrar y salir de cada etapa).

### C2 — Captura estructurada del pedido

- **Formulario** del vendedor: cliente (de la base de demo), productos del catálogo con precio de la tabla única,
  región/ciudad de entrega y condición de pago. Validaciones: CNPJ con dígitos verificadores, inscripción estatal no
  vacía, códigos existentes, **regla CIF/FOB** del catálogo (CIF garantizado para pedidos > USD 35.000 en capitales
  Sur/Sudeste; resto compartido o FOB). Si falla una validación, el pedido no avanza.
- **Desde PDF:** el vendedor sube la propuesta en PDF; **Claude** (modelo económico, del lado del servidor) extrae
  los campos con un nivel de confianza por campo. Los de baja confianza o que no coinciden con catálogo/tabla quedan
  marcados y **una persona los confirma** antes de enviar. La página ofrece 2-3 **PDF de ejemplo descargables**,
  uno con la trampa del kit (variante "gris" vs "negro" del mismo producto) para que el juez vea la confirmación
  humana en acción.
- Precio fuera de tabla → requiere aprobación del analista.
- Botón de apagado de la extracción: con C2-IA apagado, solo queda el formulario.

### C1 — Motor de reglas de crédito

- Al enviarse un pedido validado, el motor aplica la **versión publicada** de la matriz con los datos del cliente
  (score simulado tipo Serasa, antigüedad del CNPJ, deuda abierta, historial) y el monto.
- Resultados posibles: **aprobado automático** (tramo de bajo riesgo), **derivado al analista**, **derivado al
  gerente**. **Nunca rechaza solo:** todo rechazo lo hace una persona con justificación escrita.
- Cada decisión guarda: regla y versión aplicadas, datos de entrada en ese momento, resultado, quién intervino y por
  qué, fecha y hora. La explicación es determinista ("se aplicó la regla X de la versión Y porque …"), sin LLM.
- Bandejas del analista y del gerente con el **tiempo de espera** visible y alerta al superar el SLA.
- Botón de apagado de C1: todo vuelve al flujo manual (todo pedido al gerente), como hoy.

### Facturación y despacho

- Al aprobarse, se genera la **factura simulada** (registro con número, montos, boletos 30/60/90 según la condición)
  y la **orden de expedición** con la condición CIF/FOB ya verificada, sin volver a tipear nada.
- El rol CD ve la orden y la marca despachada. Con eso cierra el ciclo pedido → despacho medido en el tablero.

### C4 — Conciliación automática

- La analista importa un **extracto bancario de demo** (CSV provisto en la página) o usa el precargado.
- Cruce determinista por número de boleto, monto, CNPJ y fecha. Lo que coincide queda conciliado; lo que no, va a
  una **cola de excepciones** con el candidato más probable. Parciales y diferencias los resuelve una persona.
- **Recordatorios** solo para boletos vencidos con impago confirmado por la conciliación, en la bandeja de salida
  simulada (nunca a quien ya pagó).

### Tablero (directora)

- Tiempo por etapa (captura, crédito, aprobación humana, facturación, despacho) y ciclo total, contra la **línea
  base del kit** (aprobación 48 h → meta 4 h; ciclo > 5 días útiles → meta 24 h).
- % de pedidos aprobados automáticamente, pedidos trabados por etapa, excepciones abiertas, % conciliado.
- Nota visible: los datos son sintéticos.

### Auditoría y gobernanza (directora / comité)

- Registro **inmutable** (solo agregar; no se puede editar ni borrar desde la app ni desde la API): decisiones de
  crédito, confirmaciones de campos, aprobaciones, publicaciones de la matriz, uso del botón de apagado, rechazos.
- Vista de auditoría filtrable por pedido.
- Pie de cada pantalla: "Prototipo con datos sintéticos — Challenge ONE G11" y link al informe.

## 6. Cómo se construye (decidido)

Todas estas son **decisiones de Claude Code** aceptadas por Misael ("estoy ok con lo que planteás"):

- **Backend:** NestJS + TypeScript, monolito modular (un módulo por bloque: auth/usuarios, pedidos, extracción,
  crédito, aprobaciones, facturación-despacho, conciliación, gobernanza, auditoría, métricas, demo). Cada módulo
  dueño de sus tablas; comunicación entre módulos por servicios públicos y eventos en memoria. Deploy en **Railway**
  (Misael tiene lugar).
- **Frontend:** Next.js + TypeScript + Tailwind, en **Vercel**. Español en toda la UI.
- **Base y auth:** **Supabase** propio para este sistema (Postgres + Auth, plan pago disponible, así no se pausa).
- **IA:** API de Anthropic, modelo económico de Claude, solo para la extracción del PDF; clave solo en el servidor.
- **Repos:** públicos en la cuenta de GitHub de Misael (`pmpeloc`), dentro de `oracle-ai/taranis-black/` en local.
  Nombre del sistema: "Taranis Flow".
- **Versión de Node:** la LTS vigente al arrancar (verificar), fijada en `.nvmrc`.
- **Evidencias del challenge:** cada paso de construcción con IA se registra en `../evidencias/bitacora.md`
  (lineamiento obligatorio de Alura), y el sistema se suma al anexo del informe (regenerar con
  `../entrega/generador/`).

## 7. Datos de demo (del Mock Kit)

- Productos y precios: catálogo 01 (ErgoPro, SmartDesk, Silence; política CIF/FOB y condiciones de pago).
- Clientes: los 20 prospectos B2B del kit (02) con CNPJ sintéticos válidos, región, antigüedad, score simulado y
  deuda abierta, repartidos para que caigan en todos los tramos de la matriz.
- Historial: pedidos de los últimos meses (orden de 180-220 por mes según el doc 06) con tiempos por etapa que
  reproducen la línea base "antes", más pedidos recientes con el flujo nuevo, para que el tablero muestre el
  contraste.
- Extracto bancario de demo con coincidencias exactas, parciales, diferencias y un pago duplicado.
- PDF de propuesta de ejemplo (2-3), uno con la trampa gris/negro.

## 8. Decisiones tras la revisión del diseño (calls de Claude Code, a revisar por Misael)

1. **Plazo y alcance.** Sin recorte: Misael pidió la solución completa y estima 2-3 días de construcción; no hay
   fecha límite publicada y el informe ya está terminado (el sistema se suma al anexo después). Orden de construcción
   para tener siempre algo demostrable: (a) base, auth, roles de demo, seed y reinicio; (b) Fase 0 + C1 + bandejas +
   auditoría; (c) C2 formulario; (d) facturación y despacho; (e) tablero; (f) C2 desde PDF; (g) C4; (h) pulido,
   guía y deploy. Cada letra deja la demo usable.
2. **Estado compartido, con protecciones** (no un entorno aislado por visitante). Los jueces son pocos y no
   simultáneos; aislar por sesión multiplica la complejidad sin beneficio para la demo. Protecciones: la matriz solo
   acepta umbrales dentro de rangos válidos; el botón de apagado y una matriz publicada por un juez **vuelven solos
   al estado por defecto a los 30 minutos**; el botón "Restablecer demo" restaura todo; además hay reinicio diario
   automático. La pantalla de ingreso avisa que la demo es compartida.
3. **Auditoría inmutable y reinicio.** El registro no se puede editar ni borrar con los roles de la app (lo impide
   la base, no solo la interfaz). El reinicio corre con la clave de servicio, por fuera de la app: borra los datos de
   demo, incluida la auditoría de esa "época", y el **primer registro de la época nueva** es "Demo restablecida"
   (fecha, hora y origen: botón o tarea diaria). Para mostrar la inmutabilidad, la vista de auditoría explica que no
   hay forma de editar o borrar entradas y el intento por API devuelve error.
4. **Quién confirma los campos extraídos del PDF: el vendedor**, en el mismo formulario, antes de enviar (es quien
   conoce el pedido). El analista solo aprueba precios fuera de tabla. (Se corrige la tabla de roles: el analista no
   confirma campos extraídos.)
5. **Datos del tablero, coherentes con el informe.** El historial "antes" reproduce la línea base del kit (crédito
   ~48 h, ciclo > 5 días hábiles). El "después" son **semanas de piloto simulado**, rotuladas así, con valores del
   **escenario esperado** del informe (mejora parcial: no se muestran las metas ya cumplidas), más los pedidos que
   los jueces generen en vivo, que sí son reales y rápidos porque las reglas corren de verdad. El tablero separa
   "piloto simulado" de "en vivo".
6. **PDF y gasto de IA.** Se acepta cualquier PDF con límites: hasta 2 MB y 3 páginas, tope de usos por IP y por día,
   y un límite de gasto mensual configurado en la consola de Anthropic. Si el documento no parece una propuesta, se
   avisa y se vuelve al formulario. **Los PDF de ejemplo tienen la respuesta guardada** (por hash del archivo), así
   la demo funciona aunque la API no responda en ese momento.

## 9. Lo que queda a criterio de quien construye

- Diseño visual (sobrio, legible en celular; no hace falta la marca de Red Impulso: es un trabajo del challenge).
- Umbrales iniciales de la matriz: proponer valores razonables y coherentes con el kit (por ejemplo, el catálogo dice
  que compras < USD 10.000 van a 30 días o tarjeta y que el 30/60/90 exige CNPJ > 2 años), y dejarlos editables.
- Esquema exacto de tablas, nombres de endpoints, estructura de carpetas.
- Mecanismo del reinicio de demo (script de seed idempotente).
- Cantidad exacta de pedidos de historial.
