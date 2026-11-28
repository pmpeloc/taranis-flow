import { expect, Page, test } from "@playwright/test";

// Recorrido de punta a punta contra el deploy real (API + Supabase de verdad).
// Uso: E2E_BASE_URL=https://taranis-flow.vercel.app E2E_API_URL=https://taranis-flow-api-production.up.railway.app \
//      E2E_JOURNEY=1 npx playwright test e2e/journey.spec.ts
// Deja la demo restablecida al terminar.
test.skip(!process.env.E2E_JOURNEY, "Se omite: falta E2E_JOURNEY=1 (corre contra el deploy real)");
test.describe.configure({ mode: "serial" });
test.setTimeout(180_000);

const API = process.env.E2E_API_URL ?? "https://taranis-flow-api-production.up.railway.app";

async function enterAs(page: Page, role: string) {
  await page.goto("/ingresar");
  await page.locator(`button[data-role="${role}"]`).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/ingresar"));
}

async function logout(page: Page) {
  await page.evaluate(() => localStorage.clear());
}

// Reinicio de la demo (límite de uno por minuto: reintenta si hace falta).
async function resetDemo(page: Page) {
  for (let i = 0; i < 8; i++) {
    const r = await page.request.post(`${API}/demo/reset`);
    if (r.ok()) return;
    expect(r.status(), "el reinicio solo puede fallar por el límite de un minuto").toBe(429);
    await page.waitForTimeout(10_000);
  }
  throw new Error("No se pudo restablecer la demo");
}

// Carga un pedido desde el formulario: cliente, un producto y su cantidad. Devuelve el id del pedido.
async function createOrder(page: Page, client: string, productName: string, qty: number) {
  await page.goto("/pedidos/nuevo");
  const clientSelect = page.locator("#client");
  await expect(clientSelect.locator("option", { hasText: client })).toHaveCount(1);
  await clientSelect.selectOption({ label: await clientSelect.locator("option", { hasText: client }).innerText() });
  const add = page.locator("#add");
  const option = add.locator("option", { hasText: productName }).first();
  await add.selectOption({ label: await option.innerText() });
  const qtyInput = page.getByLabel("Cantidad").first();
  await qtyInput.fill(String(qty));
  await page.getByRole("button", { name: /Enviar pedido/ }).click();
  await page.waitForURL(/\/pedidos\/[0-9a-f-]{36}$/);
  return page.url().split("/").pop()!;
}

let smallId = "";
let bigId = "";
let offId = "";

test("1. pedido chico de un cliente sólido: lo aprueba el motor solo", async ({ page }) => {
  await resetDemo(page);
  await enterAs(page, "seller");
  smallId = await createOrder(page, "FinCloud Soluções", "SmartDesk Pro Compact 120", 1);
  // Next deja montada (oculta) la pantalla anterior: se busca solo el título visible.
  await expect(page.getByRole("heading", { level: 1, name: /Pedido PED/ })).toBeVisible({ timeout: 20_000 });
  // El pedido pasa por crédito automático y, aprobado, se factura.
  await expect(page.getByText(/^(Aprobado|Facturado)$/).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
});

test("2. pedido grande: va a la bandeja del gerente", async ({ page }) => {
  await enterAs(page, "seller");
  bigId = await createOrder(page, "FinCloud Soluções", "Silence Quad", 6);
  await expect(page.getByText("En revisión del gerente").filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
  await logout(page);

  await enterAs(page, "manager");
  await page.goto("/bandeja");
  const number = await page.request
    .get(`${API}/orders/${bigId}`, {
      headers: { Authorization: `Bearer ${await token(page)}` },
    })
    .then((r) => r.json())
    .then((d) => d.order.number as string);
  await expect(page.getByText(number)).toBeVisible();
});

test("3. el gerente no puede rechazar sin justificación; con justificación queda en la auditoría", async ({ page }) => {
  await enterAs(page, "manager");
  await page.goto("/bandeja");
  const t = await token(page);
  const detail = await (await page.request.get(`${API}/orders/${bigId}`, { headers: { Authorization: `Bearer ${t}` } })).json();
  const row = page.locator("li", { hasText: detail.order.number });
  await row.getByRole("button", { name: "Rechazar" }).click();
  // Sin justificación (o con menos de 10 caracteres) el botón no habilita.
  await row.locator("textarea").fill("corto");
  await expect(row.getByRole("button", { name: "Confirmar rechazo" })).toBeDisabled();
  // La API también lo rechaza aunque alguien saltee la pantalla.
  const direct = await page.request.post(`${API}/orders/${bigId}/decision`, {
    headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
    data: { decision: "rejected", justification: "" },
  });
  expect(direct.status()).toBe(400);

  await row.locator("textarea").fill("Concentración de riesgo: supera el cupo del cliente para este trimestre.");
  await row.getByRole("button", { name: "Confirmar rechazo" }).click();
  await expect(page.getByText(detail.order.number)).toHaveCount(0, { timeout: 15_000 });

  // Doble decisión sobre el mismo pedido: 409.
  const again = await page.request.post(`${API}/orders/${bigId}/decision`, {
    headers: { Authorization: `Bearer ${t}`, "Content-Type": "application/json" },
    data: { decision: "approved" },
  });
  expect(again.status()).toBe(409);
  await logout(page);

  await enterAs(page, "director");
  await page.goto("/auditoria");
  await expect(page.getByText("Decisión humana sobre el pedido").filter({ visible: true }).first()).toBeVisible();
});

test("4. el centro de distribución despacha el pedido aprobado", async ({ page }) => {
  await enterAs(page, "warehouse");
  await page.goto("/despacho");
  const t = await token(page);
  const detail = await (await page.request.get(`${API}/orders/${smallId}`, { headers: { Authorization: `Bearer ${t}` } })).json();
  const row = page.locator("li", { hasText: detail.order.number });
  await expect(row).toBeVisible({ timeout: 20_000 });
  await row.getByRole("button", { name: "Marcar despachado" }).click();
  await expect(page.getByText(detail.order.number)).toHaveCount(0, { timeout: 15_000 });
});

test("5. con el motor apagado, hasta un pedido chico va a una persona", async ({ page }) => {
  await enterAs(page, "director");
  await page.goto("/gobernanza");
  const engine = page.getByRole("switch", { name: "Motor de crédito" });
  await expect(engine).toHaveAttribute("aria-checked", "true");
  await engine.click();
  await expect(engine).toHaveAttribute("aria-checked", "false", { timeout: 15_000 });
  await logout(page);

  await enterAs(page, "seller");
  offId = await createOrder(page, "FinCloud Soluções", "SmartDesk Pro Compact 120", 1);
  await expect(page.getByText(/En revisión del (gerente|analista)/).filter({ visible: true }).first()).toBeVisible({ timeout: 20_000 });
});

test("6. restablecer la demo borra el recorrido y deja el motor encendido", async ({ page }) => {
  await resetDemo(page);
  await enterAs(page, "director");
  const t = await token(page);
  for (const id of [smallId, bigId, offId]) {
    const r = await page.request.get(`${API}/orders/${id}`, { headers: { Authorization: `Bearer ${t}` } });
    expect(r.status(), `el pedido ${id} tendría que haber desaparecido`).toBe(404);
  }
  await page.goto("/gobernanza");
  await expect(page.getByRole("switch", { name: "Motor de crédito" })).toHaveAttribute("aria-checked", "true");
  await page.goto("/auditoria");
  await expect(page.locator("tbody tr").first()).toContainText("Demo restablecida");
});

// Token de la sesión actual (lo guarda supabase-js en localStorage).
async function token(page: Page): Promise<string> {
  return page.evaluate(() => {
    const key = Object.keys(localStorage).find((k) => k.endsWith("-auth-token"))!;
    return JSON.parse(localStorage.getItem(key)!).access_token as string;
  });
}
