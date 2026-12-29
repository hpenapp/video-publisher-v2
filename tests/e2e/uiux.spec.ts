/** Comportamientos de la revisión UI/UX que solo se ven en un navegador real. */
import { expect, test } from "./fixtures.ts";

test("el primer Tab ofrece saltar al contenido y lleva el foco allí", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByTestId("situacion")).toBeVisible();
  await page.keyboard.press("Tab");
  const salto = page.getByRole("link", { name: "Saltar al contenido" });
  await expect(salto).toBeFocused();
  await expect(salto).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("main")).toBeFocused();
});

test("en un teléfono, la barra fija no tapa el campo enfocado", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto("/estudio/ep12-animal-12");
  const campo = page.getByLabel("Hashtags");
  await expect(campo).toBeVisible();
  await campo.evaluate((el) => {
    // Justo detrás de la barra: el foco debe traerlo por encima.
    window.scrollBy(0, el.getBoundingClientRect().bottom - window.innerHeight);
  });
  await campo.focus();
  const barra = await page.getByRole("region", { name: "Acciones" }).boundingBox();
  const caja = await campo.boundingBox();
  expect((caja?.y ?? 0) + (caja?.height ?? 0)).toBeLessThanOrEqual((barra?.y ?? 0) + 1);
});

test("enfocar los botones de la barra fija no desplaza la página", async ({ page }) => {
  await page.goto("/estudio/ep12-animal-12");
  const boton = page.getByRole("button", { name: "Más acciones" });
  await expect(page.getByLabel("Texto")).toBeVisible();
  await boton.focus();
  await boton.click();
  await page.keyboard.press("Escape");
  await expect(boton).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

test("el episodio abierto queda a la vista en la lista", async ({ page }) => {
  await page.goto("/estudio/ep16-animal-16");
  const lista = page.getByRole("complementary", { name: "Episodios" });
  await expect(lista.getByRole("link", { name: /ep16-animal-16/ })).toBeInViewport();
  // Solo se movió la lista, no la página.
  await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

for (const boton of ["Descartar y salir", "Guardar y salir"]) {
  test(`tras «${boton}», el foco queda en el contenido y no en el menú`, async ({ page }) => {
    await page.goto("/estudio/ep10-animal-10");
    const texto = page.getByLabel("Texto");
    await texto.fill(`Cambio antes de ${boton.toLowerCase()}.`);
    await page.getByRole("link", { name: "Actividad" }).first().click();
    await page.getByRole("alertdialog").getByRole("button", { name: boton }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Actividad" })).toBeVisible();
    // La devolución de foco del diálogo llega un instante después del cierre.
    await page.waitForTimeout(300);
    await expect(page.getByRole("main")).toBeFocused();
  });
}

test("en un teléfono, «Cerrar aviso» mide 44 px", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/estudio/ep10-animal-10");
  await page.getByLabel("Texto").fill("Texto para provocar un aviso.");
  await page.getByRole("button", { name: "Guardar" }).click();
  const caja = await page.getByRole("button", { name: "Cerrar aviso" }).boundingBox();
  expect(Math.min(caja?.width ?? 0, caja?.height ?? 0)).toBeGreaterThanOrEqual(44);
});
