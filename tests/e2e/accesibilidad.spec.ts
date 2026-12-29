/**
 * Accesibilidad (WCAG 2.0/2.1 A y AA con axe): 0 violaciones en cada pantalla, en tema claro y
 * oscuro, y con cada diálogo, menú y popover abierto.
 */
import type { Page } from "@playwright/test";
import { aprobarPorApi, conTema, esperarTema, sinViolaciones, TEMAS } from "./apoyo-e2e.ts";
import { expect, test } from "./fixtures.ts";

const PANTALLAS = [
  { nombre: "Panel (matriz)", ruta: "/", espera: (p: Page) => p.getByTestId("situacion") },
  {
    nombre: "Panel (calendario)",
    ruta: "/?vista=calendario&mes=2030-01",
    espera: (p: Page) => p.getByRole("heading", { level: 2, name: "enero de 2030" }),
  },
  {
    nombre: "Estudio (borrador)",
    ruta: "/estudio/ep12-animal-12",
    espera: (p: Page) => p.getByLabel("Texto"),
  },
  {
    nombre: "Estudio (solo lectura)",
    ruta: "/estudio/ep03-animal-3",
    espera: (p: Page) => p.getByText("Solo lectura").first(),
  },
  {
    nombre: "Actividad",
    ruta: "/actividad",
    espera: (p: Page) => p.getByRole("heading", { level: 1, name: "Actividad" }),
  },
  {
    nombre: "Por revisar",
    ruta: "/revision",
    espera: (p: Page) => p.getByRole("heading", { level: 1, name: /Por revisar/ }),
  },
  {
    nombre: "Conexiones",
    ruta: "/conexiones",
    espera: (p: Page) => p.getByRole("heading", { level: 1, name: "Conexiones" }),
  },
  {
    nombre: "Entrar",
    ruta: "/entrar",
    espera: (p: Page) => p.getByRole("heading", { level: 1 }),
  },
];

async function abrir(page: Page, ruta: string, tema: (typeof TEMAS)[number]) {
  await conTema(page, tema);
  await page.goto(ruta);
  await esperarTema(page, tema);
}

for (const tema of TEMAS) {
  test.describe(`axe, tema ${tema}`, () => {
    for (const pantalla of PANTALLAS) {
      test(`${pantalla.nombre}: 0 violaciones`, async ({ page }) => {
        await abrir(page, pantalla.ruta, tema);
        await expect(pantalla.espera(page)).toBeVisible();
        if (pantalla.ruta.startsWith("/estudio")) {
          await expect
            .poll(() => page.locator("video").evaluate((v: HTMLVideoElement) => v.readyState))
            .toBeGreaterThanOrEqual(1);
        }
        await sinViolaciones(page);
      });
    }

    test("Estudio: menú «Otras», Simulación y diálogo Aprobar abiertos", async ({ page }) => {
      // ep16 no lo usa ningún otro spec: se aprueba por la API para que ofrezca «Simular».
      await page.goto("/");
      await aprobarPorApi(page, "ep16-animal-16");
      await abrir(page, "/estudio/ep16-animal-16", tema);
      await expect(page.getByLabel("Texto")).toBeVisible();
      await page.getByRole("button", { name: "Más acciones" }).click();
      await expect(page.getByRole("menuitem", { name: /Simular/ })).toBeVisible();
      await sinViolaciones(page);
      await page.getByRole("menuitem", { name: /Simular/ }).click();
      const simulacion = page.getByRole("alertdialog", { name: "Simulación" });
      await expect(simulacion.getByRole("heading", { name: "YouTube" })).toBeVisible();
      await sinViolaciones(page);
      await simulacion.getByRole("button", { name: "Cerrar" }).click();
      await expect(simulacion).toBeHidden();

      await abrir(page, "/estudio/ep12-animal-12", tema);
      await expect(page.getByLabel("Texto")).toBeVisible();
      await page.getByRole("button", { name: "Aprobar", exact: true }).click();
      const aprobar = page.getByRole("alertdialog", { name: "Aprobar el episodio" });
      await expect(aprobar.getByRole("button", { name: "Cancelar" })).toBeFocused();
      await sinViolaciones(page);
      await aprobar.getByRole("button", { name: "Cancelar" }).click();
      await expect(aprobar).toBeHidden();
    });

    test("Estudio: marcar, restablecer y cambios sin guardar", async ({ page }) => {
      await abrir(page, "/estudio/ep03-animal-3", tema);
      await expect(page.getByText("Solo lectura").first()).toBeVisible();
      await page.getByRole("button", { name: "Más acciones" }).click();
      await page.getByRole("menuitem", { name: /^Marcar YouTube a mano/ }).click();
      const marcar = page.getByRole("alertdialog");
      await expect(marcar).toBeVisible();
      await sinViolaciones(page);
      await marcar.getByRole("button", { name: "Cancelar" }).click();
      await expect(marcar).toBeHidden();

      await page.getByRole("button", { name: "Más acciones" }).click();
      await page.getByRole("menuitem", { name: /^Restablecer YouTube/ }).click();
      await expect(marcar).toBeVisible();
      await sinViolaciones(page);
      await marcar.getByRole("button", { name: "Cancelar" }).click();

      await abrir(page, "/estudio/ep12-animal-12", tema);
      const campo = page.getByLabel("Texto");
      await campo.click();
      await campo.press("Control+End");
      await campo.pressSequentially(" sin guardar");
      await page
        .getByRole("complementary", { name: "Episodios" })
        .getByRole("link", { name: /ep13-animal-13/ })
        .click();
      const salida = page.getByRole("alertdialog", { name: "Tienes cambios sin guardar" });
      await expect(salida).toBeVisible();
      await sinViolaciones(page);
      await salida.getByRole("button", { name: "Seguir editando" }).click();
    });

    test("Estudio: Programar / Subir con una red marcada", async ({ page }) => {
      // ep16 no lo usa ningún otro spec: se aprueba por la API para poder abrir el diálogo.
      await page.goto("/");
      await aprobarPorApi(page, "ep16-animal-16");
      await abrir(page, "/estudio/ep16-animal-16", tema);
      await page.getByRole("button", { name: "Programar / Subir" }).click();
      const publicar = page.getByRole("alertdialog", { name: "Programar / Subir" });
      await expect(publicar).toBeVisible();
      await publicar.getByLabel("YouTube").check();
      await expect(publicar.getByRole("button", { name: "Subir a YouTube" })).toBeEnabled();
      await sinViolaciones(page);
      await publicar.getByRole("button", { name: "Cancelar" }).click();
    });

    test("Panel: reprogramar, notificaciones y nuevo episodio", async ({ page }) => {
      await abrir(page, "/", tema);
      await expect(page.getByTestId("situacion")).toBeVisible();
      await page.getByRole("button", { name: "Reprogramar…" }).click();
      await page.getByLabel("Elegir ep13-animal-13").check();
      await sinViolaciones(page);
      await page.getByRole("button", { name: "Reprogramar 1" }).click();
      const dialogo = page.getByRole("alertdialog", { name: "Reprogramar episodios" });
      await dialogo.getByRole("button", { name: "Ver vista previa" }).click();
      await expect(dialogo.getByRole("button", { name: "Aplicar a 1 episodio" })).toBeEnabled();
      await sinViolaciones(page);
      await dialogo.getByRole("button", { name: "Cancelar" }).click();

      await page.getByRole("button", { name: /^Notificaciones/ }).click();
      await expect(page.getByRole("dialog", { name: "Centro de notificaciones" })).toBeVisible();
      await sinViolaciones(page);
      await page.keyboard.press("Escape");
    });
  });
}
