import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const abrirPanel = async (page: Page, consulta = "") => {
  await page.goto(`/${consulta}`);
  await expect(page.getByRole("heading", { level: 1, name: "Panel" })).toBeVisible();
  await expect(page.getByTestId("situacion")).toBeVisible();
};

test.describe("Panel", () => {
  test("de un vistazo: situación, tarjetas por red, alertas y matriz con todos los episodios", async ({
    page,
  }) => {
    await abrirPanel(page);
    await expect(page.getByTestId("situacion")).toContainText("contenido hasta el");
    const tarjetas = page.getByRole("list", { name: "Estado por red" });
    await expect(tarjetas.getByRole("button")).toHaveCount(4);
    await expect(
      tarjetas.getByRole("button", { name: /^YouTube: \d+ de \d+ publicados/ }),
    ).toBeVisible();
    await expect(page.getByRole("table").getByRole("row")).not.toHaveCount(0);
    // Una fila por episodio: los 16 de la raíz de prueba (y los que otros specs hayan creado).
    await expect
      .poll(() => page.locator("tbody tr[data-episodio]").count())
      .toBeGreaterThanOrEqual(16);
  });

  test("tarjeta → filtro de red en la URL → celda → episodio y red correctos", async ({ page }) => {
    await abrirPanel(page);
    await page.getByRole("button", { name: /^TikTok: .*Filtrar por esta red/ }).click();
    await expect(page).toHaveURL(/\?red=tiktok$/);
    await expect(page.getByRole("table").getByRole("columnheader")).toHaveText([
      "Episodio",
      "TikTok",
    ]);

    await page.getByRole("link", { name: /^ep12-animal-12, TikTok:/ }).click();
    await expect(page).toHaveURL(/\/estudio\/ep12-animal-12\?red=tiktok$/);
    await expect(page.getByRole("heading", { level: 1, name: "ep12-animal-12" })).toBeVisible();
    await expect(page.getByRole("tab", { name: "TikTok" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
  });

  test("los filtros se guardan en la URL y sobreviven a recargar", async ({ page }) => {
    await abrirPanel(page, "?estado=programado&q=ep0");
    await expect(page.getByLabel("Estado", { exact: true })).toHaveValue("programado");
    await expect(page.getByLabel("Buscar episodio")).toHaveValue("ep0");
    // ep02–ep08 están programados (YouTube, TikTok y Facebook) y ep01 publicado/programado.
    const filas = page.locator("tbody tr[data-episodio]");
    await expect(filas.first()).toBeVisible();
    for (const fila of await filas.all()) {
      await expect(fila.getByText("Programado").first()).toBeVisible();
    }
    await page.reload();
    await expect(page.getByLabel("Estado", { exact: true })).toHaveValue("programado");
    await page.getByRole("button", { name: "Limpiar filtros" }).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test("alterna entre Matriz y Calendario; el calendario muestra los chips del mes", async ({
    page,
  }) => {
    await abrirPanel(page);
    await page.getByRole("button", { name: "Calendario" }).click();
    await expect(page).toHaveURL(/vista=calendario/);
    // Hoy es otro mes que el de los datos de prueba (enero de 2030): se navega a él.
    await page.goto("/?vista=calendario&mes=2030-01");
    await expect(page.getByRole("heading", { level: 2, name: "enero de 2030" })).toBeVisible();
    // Solo la primera letra va en mayúscula: «Enero de 2030», no «Enero De 2030».
    const mes = page.getByRole("heading", { level: 2, name: "enero de 2030" });
    expect(
      await mes.evaluate((h) => ({
        todo: getComputedStyle(h).textTransform,
        primera: getComputedStyle(h, "::first-letter").textTransform,
      })),
    ).toEqual({ todo: "none", primera: "uppercase" });
    const chip = page.getByRole("link", { name: /^ep12-animal-12, 15:00\./ });
    await expect(chip).toBeVisible();
    await page.getByRole("button", { name: "Mes siguiente" }).click();
    await expect(page.getByRole("heading", { level: 2, name: "febrero de 2030" })).toBeVisible();
    await expect(page).toHaveURL(/mes=2030-02/);
    await page.getByRole("button", { name: "Mes anterior" }).click();
    await chip.click();
    await expect(page).toHaveURL(/\/estudio\/ep12-animal-12\?red=youtube$/);
    await page.goBack();
    await page.getByRole("button", { name: "Matriz" }).click();
    await expect(page.getByRole("table")).toBeVisible();
  });

  test("reprogramar 2 episodios: vista previa, omitidos y cambio aplicado", async ({ page }) => {
    await abrirPanel(page);
    await page.getByRole("button", { name: "Reprogramar…" }).click();
    await page.getByLabel("Elegir ep13-animal-13").check();
    await page.getByLabel("Elegir ep14-animal-14").check();
    // ep03 ya está en una plataforma: se omite con su motivo.
    await page.getByLabel("Elegir ep03-animal-3").check();
    await page.getByRole("button", { name: "Reprogramar 3" }).click();

    const dialogo = page.getByRole("alertdialog", { name: "Reprogramar episodios" });
    await expect(dialogo.getByRole("button", { name: "Cancelar" })).toBeFocused();
    await expect(dialogo.getByRole("button", { name: /^Aplicar/ })).toBeDisabled();
    await dialogo.getByLabel("Días a mover").fill("2");
    await dialogo.getByRole("button", { name: "Ver vista previa" }).click();
    await expect(dialogo.getByRole("button", { name: "Aplicar a 2 episodios" })).toBeEnabled();
    await expect(dialogo.getByText(/Ya hay algo en/)).toBeVisible();
    await expect(dialogo.getByRole("row", { name: /ep13-animal-13/ })).toContainText("2030");
    // El id no se parte entre líneas ni ensancha el diálogo, tampoco a 360 px.
    const tamano = page.viewportSize();
    await page.setViewportSize({ width: 360, height: 780 });
    const id = dialogo.getByText("ep13-animal-13", { exact: true });
    expect(await id.evaluate((nodo) => nodo.getClientRects().length)).toBe(1);
    const cuerpo = dialogo.locator(".overflow-y-auto");
    expect(await cuerpo.evaluate((nodo) => nodo.scrollWidth - nodo.clientWidth)).toBe(0);
    if (tamano) await page.setViewportSize(tamano);

    await dialogo.getByRole("button", { name: "Aplicar a 2 episodios" }).click();
    await expect(dialogo).toBeHidden();
    await expect(page.getByText("Se reprogramaron 2 episodios.")).toBeVisible();
    // Quedó registrado en la bitácora (dos eventos, uno por episodio).
    await page.goto("/actividad?evento=reprogramacion");
    await expect(page.getByRole("list", { name: "Eventos" }).getByRole("listitem")).toHaveCount(2);
  });

  test("notificación tras una subida: aviso en vivo, campana con total y reciente", async ({
    page,
  }) => {
    await page.goto("/estudio/ep15-animal-15");
    await expect(page.getByLabel("Texto")).toBeVisible();
    await page.getByRole("button", { name: "Aprobar", exact: true }).click();
    const aprobar = page.getByRole("alertdialog", { name: "Aprobar el episodio" });
    await aprobar.getByLabel("Revisé el video y los textos").check();
    await aprobar.getByRole("button", { name: "Aprobar", exact: true }).click();
    await expect(page.getByRole("button", { name: "Programar / Subir" })).toBeVisible();

    await page.getByRole("button", { name: "Programar / Subir" }).click();
    const publicar = page.getByRole("alertdialog", { name: "Programar / Subir" });
    await publicar.getByLabel("YouTube").check();
    await publicar.getByRole("button", { name: "Subir a YouTube" }).click();
    await expect(publicar).toBeHidden();

    await expect(page.getByText("Subida terminada: ep15-animal-15 en YouTube.")).toBeVisible({
      timeout: 30_000,
    });
    await page.getByRole("button", { name: /^Notificaciones/ }).click();
    const centro = page.getByRole("dialog", { name: "Centro de notificaciones" });
    await expect(
      centro.getByRole("region", { name: "Recientes" }).getByText("ep15-animal-15 · YouTube"),
    ).toBeVisible();
  });
});
