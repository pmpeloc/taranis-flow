import { expect, Page, test } from "@playwright/test";

// Capturas de momentos del recorrido para el video de demo (contra el deploy real).
// Uso: E2E_BASE_URL=https://taranis-flow.vercel.app E2E_VIDEO_DIR=<carpeta> npx playwright test e2e/video-shots.spec.ts
// Crea pedidos de prueba: conviene restablecer la demo después.
test.skip(!process.env.E2E_VIDEO_DIR, "Solo para el video: falta E2E_VIDEO_DIR");
test.describe.configure({ mode: "serial" });
test.setTimeout(120_000);

const DIR = process.env.E2E_VIDEO_DIR!;
const shot = (page: Page, name: string) => page.screenshot({ path: `${DIR}/${name}.png` });

async function enterAs(page: Page, role: string) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/ingresar");
  await page.locator(`button[data-role="${role}"]`).click();
  await page.waitForURL((u) => !u.pathname.startsWith("/ingresar"));
}

test("PDF con trampa: la IA lee y la persona revisa", async ({ page }) => {
  await enterAs(page, "seller");
  await page.goto("/pedidos/nuevo");
  await page.getByRole("tab", { name: /Desde PDF/ }).click();
  await shot(page, "v01-pdf-ejemplos");
  await page.getByLabel("Archivo PDF").setInputFiles("public/demo/propuesta-2.pdf");
  await expect(page.getByText("Revisá lo que leyó la IA")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${DIR}/v02-pdf-revision.png`, fullPage: true });
});

test("pedido chico aprobado por el motor y facturado", async ({ page }) => {
  await enterAs(page, "seller");
  await page.goto("/pedidos/nuevo");
  const client = page.locator("#client");
  await client.selectOption({ label: await client.locator("option", { hasText: "FinCloud" }).innerText() });
  const add = page.locator("#add");
  await add.selectOption({ label: await add.locator("option", { hasText: "Compact 120" }).first().innerText() });
  await page.waitForTimeout(400);
  await shot(page, "v03-formulario-lleno");
  await page.getByRole("button", { name: /Enviar pedido/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: /Pedido PED/ })).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${DIR}/v04-detalle-facturado.png`, fullPage: true });
});

test("rechazo con justificación del gerente", async ({ page }) => {
  await enterAs(page, "manager");
  await page.goto("/bandeja");
  const first = page.locator("li").filter({ has: page.getByRole("button", { name: "Rechazar" }) }).first();
  // Se fija la fila por su número: al tocar «Rechazar» el botón desaparece.
  const number = (await first.locator(".font-mono").first().innerText()).trim();
  const row = page.locator("li").filter({ hasText: number });
  await row.getByRole("button", { name: "Rechazar" }).click();
  await row.locator("textarea").fill("Concentración de riesgo: supera el cupo del cliente para este trimestre.");
  await page.waitForTimeout(400);
  await shot(page, "v05-rechazo-justificado");
});
