import { expect, test } from "@playwright/test";

// Requiere un Supabase real con los usuarios de demo ya cargados.
test.skip(
  !process.env.NEXT_PUBLIC_SUPABASE_URL,
  "NEXT_PUBLIC_SUPABASE_URL no está definida: se omite el e2e de login",
);

const cases = [
  { role: "seller", url: /\/pedidos$/ },
  { role: "analyst", url: /\/bandeja$/ },
  { role: "manager", url: /\/bandeja$/ },
  { role: "warehouse", url: /\/despacho$/ },
  { role: "director", url: /\/tablero$/ },
];

for (const c of cases) {
  test(`entrar como ${c.role} lleva a su home`, async ({ page }) => {
    await page.goto("/ingresar");
    await page.locator(`button[data-role="${c.role}"]`).click();
    await expect(page).toHaveURL(c.url);
  });
}

test("en 390 px no hay scroll horizontal", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/ingresar");
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth,
  );
  expect(overflow).toBe(false);
});

// Falla reportada en Discord (2026-11-28): después de «Salir», /ingresar volvía de la caché del router con el
// botón en «Entrando…» y todos deshabilitados; no se podía entrar con otro rol sin recargar.
test("salir y volver a entrar con otro rol", async ({ page }) => {
  await page.goto("/ingresar");
  await page.locator('button[data-role="manager"]').click();
  await expect(page).toHaveURL(/\/bandeja$/);
  await page.getByRole("button", { name: "Salir" }).first().click();
  await expect(page).toHaveURL(/\/ingresar$/);
  await page.locator('button[data-role="director"]').click();
  await expect(page).toHaveURL(/\/tablero$/);
});
