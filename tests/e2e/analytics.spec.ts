import { sinViolaciones } from "./apoyo-e2e.ts";
import { expect, test } from "./fixtures.ts";

test.describe("Analytics", () => {
  test("carga con las cifras sintéticas del simulador y cambia de rango", async ({ page }) => {
    await page.goto("/analytics");
    await expect(page.getByRole("heading", { level: 1, name: "Analytics" })).toBeVisible();

    // El recolector revisa lo publicado cada 10 s; la primera lectura puede tardar unos segundos.
    const resumen = page.getByRole("list", { name: "Resumen de los últimos 30 días" });
    await expect(async () => {
      await page.reload();
      await expect(resumen).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 45_000, intervals: [2000] });
    await expect(resumen.getByText("Vistas", { exact: true })).toBeVisible();
    const tabla = page.getByRole("table", { name: "Métricas por episodio y red" });
    await expect(tabla.getByText("YouTube").first()).toBeVisible();
    await expect(tabla.getByText(/\d+ vistas/).first()).toBeVisible();

    await page.getByLabel("Rango").selectOption("7");
    await expect(page).toHaveURL(/dias=7/);
    await expect(page.getByRole("list", { name: "Resumen de los últimos 7 días" })).toBeVisible();

    // Con tan pocos datos no se recomienda ninguna hora.
    await expect(page.getByRole("heading", { name: "Mejores horas" })).toBeVisible();
    await expect(page.getByText(/Datos insuficientes/).first()).toBeVisible();
  });

  test("«Actualizar métricas» relee y muestra el estado, sin violaciones de accesibilidad", async ({
    page,
  }) => {
    await page.goto("/analytics");
    await page.getByRole("button", { name: "Actualizar métricas" }).click();
    await expect(
      page.getByRole("status").filter({ hasText: /publicación|publicaciones/ }),
    ).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Analytics" })).toBeVisible();
    await sinViolaciones(page);
  });

  test("«Vincular externos» abre el diálogo y no tiene violaciones de accesibilidad", async ({
    page,
  }) => {
    await page.goto("/analytics");
    await page.getByRole("button", { name: "Vincular externos" }).click();
    const dialogo = page.getByRole("alertdialog", { name: "Vincular publicaciones externas" });
    await expect(dialogo).toBeVisible();
    await expect(dialogo.getByRole("button", { name: "Sincronizar con Zernio" })).toBeVisible();
    // Cargado el contenido (con pendientes, sin ellos o sin Zernio): ya no queda el esqueleto.
    await expect(
      dialogo.getByText(/No hay nada por vincular|modo de publicación real|Episodio \d+ ·/).first(),
    ).toBeVisible();
    await expect(
      dialogo.getByRole("status", { name: "Cargando publicaciones externas" }),
    ).toHaveCount(0);
    await sinViolaciones(page);
  });

  test("está en la navegación y no tiene violaciones de accesibilidad", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("link", { name: "Analytics" }).first().click();
    await expect(page).toHaveURL(/\/analytics$/);
    await expect(page.getByRole("table", { name: "Métricas por episodio y red" })).toBeVisible();
    await sinViolaciones(page);
  });
});
