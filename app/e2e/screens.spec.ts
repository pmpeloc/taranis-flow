import { expect, test } from "@playwright/test";
import { mkdirSync } from "node:fs";

// Capturas de cada pantalla con datos reales (login real), a 1440 y 390 px.
// Uso: E2E_BASE_URL=... E2E_SHOTS_DIR=... npx playwright test e2e/screens.spec.ts
test.skip(!process.env.E2E_SHOTS_DIR, "Solo para capturas: falta E2E_SHOTS_DIR");

const SHOTS = process.env.E2E_SHOTS_DIR!;
const ROUTES: { role: string; paths: string[] }[] = [
  { role: "seller", paths: ["/pedidos", "/pedidos/nuevo"] },
  { role: "manager", paths: ["/bandeja"] },
  { role: "warehouse", paths: ["/despacho"] },
  { role: "director", paths: ["/tablero", "/gobernanza", "/auditoria", "/conciliacion"] },
];

for (const width of [1440, 390]) {
  test(`ingreso a ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
    await page.goto("/ingresar");
    mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: `${SHOTS}/ingresar-${width}.png`, fullPage: true });
  });
  for (const r of ROUTES) {
    test(`${r.role} a ${width}`, async ({ page }) => {
      test.setTimeout(90_000);
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await page.goto("/ingresar");
      await page.locator(`button[data-role="${r.role}"]`).click();
      await page.waitForURL((u) => !u.pathname.startsWith("/ingresar"));
      for (const p of r.paths) {
        await page.goto(p);
        await expect(page.locator("h1").first()).toBeVisible();
        await page.waitForLoadState("networkidle");
        await page.waitForTimeout(800);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        expect(overflow, `${p} con scroll horizontal a ${width}`).toBe(false);
        await page.screenshot({ path: `${SHOTS}/${p.replace(/\//g, "_")}-${width}.png`, fullPage: true });
      }
    });
  }
}
