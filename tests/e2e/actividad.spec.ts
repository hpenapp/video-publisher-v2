import { expect, test } from "./fixtures.ts";

test.describe("Actividad", () => {
  test("muestra la bitácora de v1 y de v2 con frases en español y detalle plegado", async ({
    page,
  }) => {
    await page.goto("/actividad");
    await expect(page.getByRole("heading", { level: 1, name: "Actividad" })).toBeVisible();
    const lista = page.getByRole("list", { name: "Eventos" });
    await expect(lista.getByText("Se sincronizó desde v1").first()).toBeVisible();
    // El evento de la bitácora de v1 llega con su origen.
    await expect(lista.getByText("Se creó el episodio")).toBeVisible();

    const detalle = lista.locator("details").first();
    await expect(detalle).not.toHaveAttribute("open", "");
    await detalle.locator("summary").click();
    await expect(detalle.locator("pre")).toBeVisible();
    await expect(detalle.locator("pre")).toContainText("{");
  });

  test("filtra por tipo de evento y por episodio, y lo deja en la URL", async ({ page }) => {
    await page.goto("/actividad");
    await page.getByLabel("Tipo de evento").selectOption("importacion");
    await expect(page).toHaveURL(/evento=importacion/);
    const lista = page.getByRole("list", { name: "Eventos" });
    await expect(lista.getByRole("listitem")).toHaveCount(1);

    await page.getByLabel("Tipo de evento").selectOption("");
    await page.getByLabel("Episodio", { exact: true }).selectOption("ep01-animal-1");
    await expect(page).toHaveURL(/episodio=ep01-animal-1/);
    await expect(page.getByText("Sin actividad")).toBeVisible();
    await page.getByRole("button", { name: "Limpiar filtros" }).click();
    await expect(page).toHaveURL(/\/actividad$/);
  });
});
