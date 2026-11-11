import { expect, test, Page } from "@playwright/test";
import { mkdirSync } from "node:fs";

// Requiere el servidor de la app levantado con NEXT_PUBLIC_SUPABASE_URL=http://localhost:54321,
// NEXT_PUBLIC_SUPABASE_ANON_KEY (cualquier valor) y NEXT_PUBLIC_API_URL=http://localhost:3000,
// y correr los tests con E2E_MOCKED=1. No necesita Supabase ni API reales: se interceptan
// todas las llamadas externas con datos de prueba.
test.skip(!process.env.E2E_MOCKED, "Se omite: falta E2E_MOCKED=1 (servidor con Supabase falso, ver comentario)");

// Si se define, se guardan capturas de cada pantalla en esa carpeta.
const SHOTS = process.env.E2E_SHOTS_DIR;

const client = {
  id: "c1",
  name: "Distribuidora Atlántico del Sur Sociedade Limitada",
  cnpj: "12.345.678/0001-90",
  region: "SP",
  city: "São José do Rio Preto",
  is_capital: false,
};
const product = { id: "p1", code: "TB-100", name: "Tubo de conexión reforzado 100 mm", unit_price: 1250.5 };
const order = {
  id: "o1",
  number: "PED-2026-0001",
  status: "analyst_review",
  total: 125050,
  created_at: "2026-11-01T10:00:00Z",
  client: { name: client.name },
};

const fixtures: Record<string, unknown> = {
  "/orders": [order, { ...order, id: "o2", number: "PED-2026-0002", status: "approved" }],
  "/orders/o1": {
    order: {
      number: order.number,
      status: "invoiced",
      total: order.total,
      freight_mode: "CIF",
      payment_terms: "30/60/90 días",
      client,
      items: [{ qty: 100, unit_price: 1250.5, off_table: true, product }],
    },
    timeline: [
      { stage: "capture", entered_at: "2026-11-01T10:00:00Z", left_at: "2026-11-01T11:00:00Z" },
      { stage: "credit", entered_at: "2026-11-01T11:00:00Z", left_at: null },
    ],
    audit: [{ id: 1, at: "2026-11-01T10:00:00Z", actor: "vendedor@taranis.demo", action: "order.created" }],
    invoice: {
      number: "FAC-0001",
      amount: 125050,
      boletos: [{ number: "BOL-0001-1", due_date: "2026-12-01", amount: 41683.33, status: "open" }],
    },
  },
  "/catalog/clients": [client],
  "/catalog/products": [product],
  "/inbox": [
    {
      id: "o1",
      number: order.number,
      status: "analyst_review",
      total: order.total,
      clientName: client.name,
      explanation: "Score 640 por debajo del mínimo para aprobación automática; deuda abierta de USD 20.000.",
      waitingHours: 30,
      overSla: true,
    },
    {
      id: "o3",
      number: "PED-2026-0003",
      status: "pending_price_approval",
      total: 8000,
      clientName: "Cliente corto",
      explanation: null,
      waitingHours: 2,
      overSla: false,
    },
  ],
  "/dispatch": [
    {
      orderId: "o1",
      number: order.number,
      clientName: client.name,
      city: client.city,
      region: client.region,
      freightMode: "CIF",
      releasedAt: "2026-11-02T09:00:00Z",
    },
  ],
  "/metrics": (["baseline", "pilot", "live"] as const).map((segment, i) => ({
    segment,
    medianCreditHours: [48, 2, 5][i],
    medianCycleBusinessDays: [9, 3, 4][i],
    autoApprovedPct: [0, 62, 55][i],
    stuckByStage: { capture: 1, credit: 4, human_approval: 7, billing: 2, dispatch: 0 },
  })),
  "/audit": Array.from({ length: 6 }, (_, i) => ({
    id: i + 1,
    at: "2026-11-01T10:00:00Z",
    actor: "gerente.financiero@taranis.demo",
    action: "order.price_approved_by_manager",
    entity: "order",
    entity_id: "7b1f3c2e-4a5d-4e6f-8a9b-0c1d2e3f4a5b",
  })),
  "/governance/rules": {
    version: 3,
    thresholds: {
      autoMaxAmount: 50000,
      autoMinScore: 700,
      autoMinCnpjAgeYears: 2,
      autoMaxOpenDebt: 10000,
      analystMaxAmount: 200000,
      analystMinScore: 500,
    },
    isDefault: false,
    revertAt: new Date(Date.now() + 10 * 60000).toISOString(),
  },
  "/governance/flags": [
    { module: "credit_engine", enabled: false, revertAt: new Date(Date.now() + 10 * 60000).toISOString() },
    { module: "pdf_extraction", enabled: true, revertAt: null },
  ],
  "/reconciliation": {
    matchedCount: 1,
    matched: [{ kind: "exact", date: "2026-11-02", amount: 41683.33, boletoNumber: "BOL-0001-1", boletoStatus: "paid" }],
    review: [
      {
        txId: "t1",
        date: "2026-11-03",
        amount: 20000,
        reference: "BOL-0001-1",
        reason: "partial",
        candidate: { id: "b1", number: "BOL-0001-1", amount: 41683.33, status: "open", clientName: client.name },
      },
      { txId: "t2", date: "2026-11-03", amount: 500, reference: "", reason: "no_reference", candidate: null },
    ],
    outbox: [
      { id: "m1", kind: "reminder", to: "cobranzas@cliente.example", body: "Recordatorio de pago del boleto BOL-0001-1", createdAt: "2026-11-03T10:00:00Z" },
    ],
  },
};

const PAGES: { path: string; role: string; heading: RegExp }[] = [
  { path: "/ingresar", role: "none", heading: /Taranis Flow/ },
  { path: "/pedidos", role: "seller", heading: /Pedidos/ },
  { path: "/pedidos/nuevo", role: "seller", heading: /pedido/i },
  { path: "/pedidos/o1", role: "seller", heading: /Pedido PED/ },
  { path: "/bandeja", role: "manager", heading: /Bandeja/ },
  { path: "/despacho", role: "warehouse", heading: /Despacho/ },
  { path: "/tablero", role: "director", heading: /Tablero/ },
  { path: "/gobernanza", role: "director", heading: /Gobernanza/ },
  { path: "/auditoria", role: "director", heading: /Auditoría/ },
  { path: "/conciliacion", role: "director", heading: /Conciliación/ },
];

// Intercepta todo lo que no sea la propia app (API y Supabase) y deja una sesión falsa en localStorage.
async function mock(page: Page, role: string, baseURL: string) {
  const appOrigin = new URL(baseURL).origin;
  // La clave de supabase-js usa el primer tramo del host de NEXT_PUBLIC_SUPABASE_URL (localhost).
  await page.addInitScript(() => {
    const user = { id: "u1", aud: "authenticated", email: "demo@taranis.demo", app_metadata: {}, user_metadata: {}, created_at: "2026-01-01T00:00:00Z" };
    localStorage.setItem(
      "sb-localhost-auth-token",
      JSON.stringify({ access_token: "x.y.z", refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user }),
    );
  });
  await page.route(
    (u) => u.origin !== appOrigin,
    async (route) => {
      const path = new URL(route.request().url()).pathname;
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
      const json = (body: unknown, status = 200) =>
        route.fulfill({ status, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      if (path === "/me") return json({ id: "u1", role, name: "Demo" });
      if (path.startsWith("/auth/v1")) return json({});
      if (path in fixtures) return json(fixtures[path]);
      return json({ message: "sin datos de prueba" }, 404);
    },
  );
}

for (const width of [390, 1440]) {
  for (const p of PAGES) {
    test(`${p.path} a ${width} px: sin scroll horizontal ni controles chicos`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      if (p.role !== "none") await mock(page, p.role, baseURL!);
      await page.goto(p.path);
      await expect(page.getByRole("heading", { name: p.heading }).first()).toBeVisible();
      await expect(page.getByText("Cargando…")).toHaveCount(0);
      await page.waitForTimeout(300);

      const size = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(size.scrollWidth).toBeLessThanOrEqual(size.innerWidth);

      // Controles visibles con menos de 44 px de alto.
      const small = await page.evaluate(() =>
        Array.from(
          document.querySelectorAll<HTMLElement>(
            "button, select, input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=file])",
          ),
        )
          .filter((el) => el.offsetParent !== null)
          .map((el) => ({
            tag: el.tagName,
            text: (el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 30),
            h: el.getBoundingClientRect().height,
          }))
          .filter((x) => x.h < 43.5),
      );
      expect(small).toEqual([]);

      if (SHOTS) {
        mkdirSync(SHOTS, { recursive: true });
        await page.screenshot({ path: `${SHOTS}/${p.path.replace(/\//g, "_")}-${width}.png`, fullPage: true });
      }
    });
  }
}

test("la guía y el botón Restablecer demo se ven en /ingresar", async ({ page }) => {
  await page.goto("/ingresar");
  await expect(page.getByRole("region", { name: "Guía de recorrido" })).toBeVisible();
  await expect(page.getByText(/propuesta-2\.pdf/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Restablecer demo" })).toBeVisible();
  // Plegada, el botón sigue visible y la preferencia se recuerda.
  await page.getByRole("button", { name: /Guía de recorrido/ }).click();
  await expect(page.getByText(/propuesta-2\.pdf/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Restablecer demo" })).toBeVisible();
  await page.reload();
  await expect(page.getByText(/propuesta-2\.pdf/)).toHaveCount(0);
});

test("Restablecer demo muestra el límite de una vez por minuto", async ({ page, baseURL }) => {
  const appOrigin = new URL(baseURL!).origin;
  await page.route(
    (u) => u.origin !== appOrigin,
    (route) => {
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      return route.fulfill({
        status: 429,
        contentType: "application/json",
        headers: cors,
        body: JSON.stringify({ message: "Se puede restablecer la demo una vez por minuto" }),
      });
    },
  );
  await page.goto("/ingresar");
  await page.getByRole("button", { name: "Restablecer demo" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "una vez por minuto" })).toBeVisible();
});
