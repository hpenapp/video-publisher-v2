/**
 * Navegación solo con teclado: Guardar → Aprobar → Programar sin ratón, el foco inicial de cada
 * diálogo, Escape y el regreso del foco al botón que lo abrió.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

/** Tabula hasta que el foco cae en un control con ese nombre accesible (máximo `tope` pulsaciones). */
async function tabularHasta(page: Page, nombre: RegExp | string, tope = 80) {
  for (let i = 0; i < tope; i += 1) {
    await page.keyboard.press("Tab");
    const actual = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      return el ? (el.getAttribute("aria-label") ?? el.textContent ?? "").trim() : "";
    });
    if (typeof nombre === "string" ? actual === nombre : nombre.test(actual)) return;
  }
  throw new Error(`El foco no llegó a «${String(nombre)}» con el teclado.`);
}

test.describe("Teclado", () => {
  test("Guardar → Aprobar → Programar sin ratón", async ({ page }) => {
    await page.goto("/estudio/ep11-animal-11");
    const campo = page.getByLabel("Texto");
    await expect(campo).toBeVisible();

    // Foco al texto por teclado, escribir y guardar con el atajo.
    await campo.focus();
    await page.keyboard.press("Control+End");
    await page.keyboard.type(" Escrito con teclado.");
    await expect(page.getByText("Cambios sin guardar")).toBeVisible();
    await tabularHasta(page, "Guardar");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "Guardar" })).toBeHidden();

    // Aprobar: el botón se alcanza con Tab; el diálogo abre con el foco en «Cancelar».
    await tabularHasta(page, "Aprobar");
    await page.keyboard.press("Enter");
    const aprobar = page.getByRole("alertdialog", { name: "Aprobar el episodio" });
    await expect(aprobar.getByRole("button", { name: "Cancelar" })).toBeFocused();
    // Dentro del diálogo el foco queda atrapado: Tab nunca sale de él.
    for (let i = 0; i < 8; i += 1) {
      await page.keyboard.press("Tab");
      expect(await aprobar.evaluate((d) => d.contains(document.activeElement))).toBe(true);
    }
    await aprobar.getByLabel("Revisé el video y los textos").focus();
    await page.keyboard.press("Space");
    await expect(aprobar.getByLabel("Revisé el video y los textos")).toBeChecked();
    await page.keyboard.press("Tab"); // Cancelar → Aprobar (o el siguiente)
    await expect(aprobar.getByRole("button", { name: "Aprobar", exact: true })).toBeEnabled();
    await aprobar.getByRole("button", { name: "Aprobar", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(aprobar).toBeHidden();

    // Programar / Subir: abre con Enter, elige una red con Espacio y cierra con Escape.
    const programar = page.getByRole("button", { name: "Programar / Subir" });
    await expect(programar).toBeVisible();
    await tabularHasta(page, "Programar / Subir");
    await page.keyboard.press("Enter");
    const publicar = page.getByRole("alertdialog", { name: "Programar / Subir" });
    await expect(publicar.getByRole("button", { name: "Cancelar" })).toBeFocused();
    await publicar.getByLabel("YouTube").focus();
    await page.keyboard.press("Space");
    await expect(publicar.getByLabel("YouTube")).toBeChecked();
    await expect(publicar.getByRole("button", { name: "Subir a YouTube" })).toBeEnabled();
    await page.keyboard.press("Escape");
    await expect(publicar).toBeHidden();
    // El foco regresa al botón que abrió el diálogo.
    await expect(programar).toBeFocused();
  });

  test("el foco vuelve al botón que abrió cada diálogo al cerrarlo con Escape", async ({
    page,
  }) => {
    await page.goto("/estudio/ep12-animal-12");
    await expect(page.getByLabel("Texto")).toBeVisible();
    const aprobar = page.getByRole("button", { name: "Aprobar", exact: true });
    await aprobar.focus();
    await page.keyboard.press("Enter");
    const dialogo = page.getByRole("alertdialog", { name: "Aprobar el episodio" });
    await expect(dialogo).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialogo).toBeHidden();
    await expect(aprobar).toBeFocused();

    // Menú «Otras»: Enter abre, Escape cierra y el foco regresa al botón.
    const otras = page.getByRole("button", { name: "Más acciones" });
    await otras.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitem").first()).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitem")).toHaveCount(0);
    await expect(otras).toBeFocused();
  });

  test("un diálogo abierto desde «Más acciones» devuelve el foco al disparador del menú", async ({
    page,
  }) => {
    await page.goto("/estudio/ep03-animal-3");
    await expect(page.getByText("Solo lectura").first()).toBeVisible();
    const otras = page.getByRole("button", { name: "Más acciones" });
    await otras.focus();
    await page.keyboard.press("Enter");
    await page.getByRole("menuitem", { name: /^Marcar YouTube a mano/ }).focus();
    await page.keyboard.press("Enter");
    const dialogo = page.getByRole("alertdialog", { name: "Marcar YouTube" });
    await expect(dialogo).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialogo).toBeHidden();
    await expect(otras).toBeFocused();
  });

  test("Panel: reprogramar y el centro de notificaciones se operan con teclado", async ({
    page,
  }) => {
    await page.goto("/");
    await expect(page.getByTestId("situacion")).toBeVisible();
    const campana = page.getByRole("button", { name: /^Notificaciones/ });
    await campana.focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog", { name: "Centro de notificaciones" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Centro de notificaciones" })).toBeHidden();
    await expect(campana).toBeFocused();

    const reprogramar = page.getByRole("button", { name: "Reprogramar…" });
    await reprogramar.focus();
    await page.keyboard.press("Enter");
    const casilla = page.getByLabel("Elegir ep16-animal-16");
    await casilla.focus();
    await page.keyboard.press("Space");
    await expect(casilla).toBeChecked();
  });

  test("los enlaces de navegación se alcanzan con Tab", async ({ page }) => {
    await page.goto("/actividad");
    await expect(page.getByRole("heading", { level: 1, name: "Actividad" })).toBeVisible();
    await tabularHasta(page, "Conexiones");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/conexiones$/);
  });
});
