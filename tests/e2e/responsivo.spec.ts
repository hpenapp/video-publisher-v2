/**
 * Responsivo: de 360 a 1920 px y con zoom al 200 % no hay desborde horizontal, el contenido
 * principal sigue visible y los textos muy largos no rompen la disposición. El zoom al 200 %
 * se reproduce como lo ve el navegador: la mitad de píxeles CSS (viewport 720×450 con 1440×900).
 * Limitación: no es el zoom real del navegador (no cambia la escala de fuentes mínimas ni
 * `devicePixelRatio`); cubre el reflujo de la disposición, no el escalado del texto del usuario.
 * Además del desborde de la página se miden los internos: elementos visibles cuyo contenido se
 * sale de su caja o de la ventana sin ser una zona con desplazamiento propio ni un truncado
 * con puntos suspensivos.
 */
import type { Page } from "@playwright/test";
import { sinViolaciones } from "./apoyo-e2e.ts";
import { expect, test } from "./fixtures.ts";

const ANCHOS = [360, 390, 820, 1440, 1920] as const;
const ZOOM_200 = [
  { nombre: "1440×900 al 200 %", ancho: 720, alto: 450 },
  { nombre: "1280×720 al 200 %", ancho: 640, alto: 360 },
  { nombre: "320 px (400 %)", ancho: 320, alto: 256 },
] as const;
const RUTAS = [
  { ruta: "/", espera: (p: Page) => p.getByTestId("situacion") },
  {
    ruta: "/?vista=calendario&mes=2030-01",
    espera: (p: Page) => p.getByRole("heading", { level: 2, name: "enero de 2030" }),
  },
  { ruta: "/estudio/ep12-animal-12", espera: (p: Page) => p.getByLabel("Texto") },
  { ruta: "/estudio/ep03-animal-3", espera: (p: Page) => p.getByText("Solo lectura").first() },
  {
    ruta: "/actividad",
    espera: (p: Page) => p.getByRole("heading", { level: 1, name: "Actividad" }),
  },
  {
    ruta: "/revision",
    espera: (p: Page) => p.getByRole("heading", { level: 1, name: /Por revisar/ }),
  },
  {
    ruta: "/conexiones",
    espera: (p: Page) => p.getByRole("heading", { level: 1, name: "Conexiones" }),
  },
  { ruta: "/entrar", espera: (p: Page) => p.getByRole("heading", { level: 1 }) },
];

const desborde = (page: Page) =>
  page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));

/** Elementos visibles que desbordan su caja o la ventana sin permitirlo (ni scroll ni elipsis). */
async function desbordesInternos(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const ancho = window.innerWidth;
    const fallos: string[] = [];
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
      const caja = el.getBoundingClientRect();
      if (caja.width === 0 || caja.height === 0) continue;
      const estilo = getComputedStyle(el);
      if (estilo.visibility === "hidden" || estilo.display === "none") continue;
      if (el.closest(".sr-only, [aria-hidden='true']")) continue;
      // Zonas con scroll propio (y sus descendientes) pueden ser más anchas por dentro.
      let dentroDeScroll = false;
      for (let p: HTMLElement | null = el; p && p !== document.body; p = p.parentElement) {
        const ox = getComputedStyle(p).overflowX;
        if (ox === "auto" || ox === "scroll") dentroDeScroll = true;
      }
      const nombre = `${el.tagName.toLowerCase()}${el.className ? `.${String(el.className).split(" ")[0]}` : ""}`;
      if (!dentroDeScroll && caja.right > ancho + 1)
        fallos.push(`${nombre}: se sale de la ventana (${Math.round(caja.right)} > ${ancho})`);
      const propio =
        estilo.overflowX === "auto" ||
        estilo.overflowX === "scroll" ||
        estilo.overflowX === "hidden";
      if (
        !propio &&
        estilo.textOverflow !== "ellipsis" &&
        el.scrollWidth > el.clientWidth + 1 &&
        el.clientWidth > 0 &&
        estilo.display !== "inline"
      ) {
        fallos.push(`${nombre}: contenido ${el.scrollWidth} > caja ${el.clientWidth}`);
      }
    }
    return fallos.slice(0, 8);
  });
}

async function sinDesborde(page: Page, contexto: string) {
  expect(await desbordesInternos(page), `${contexto}: desbordes internos`).toEqual([]);
  const { scrollWidth, innerWidth } = await desborde(page);
  expect(
    scrollWidth,
    `${contexto}: scrollWidth ${scrollWidth} > ancho ${innerWidth}`,
  ).toBeLessThanOrEqual(innerWidth);
}

test.describe("Responsivo", () => {
  for (const ancho of ANCHOS) {
    test(`${ancho} px: ninguna pantalla desborda en horizontal`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: ancho < 800 ? 800 : 900 });
      for (const { ruta, espera } of RUTAS) {
        await page.goto(ruta);
        await expect(espera(page)).toBeVisible();
        await sinDesborde(page, `${ruta} a ${ancho} px`);
      }
    });
  }

  for (const zoom of ZOOM_200) {
    test(`zoom ${zoom.nombre}: sin desborde, contenido accesible y 0 violaciones`, async ({
      page,
    }) => {
      await page.setViewportSize({ width: zoom.ancho, height: zoom.alto });
      for (const { ruta, espera } of RUTAS) {
        await page.goto(ruta);
        await expect(espera(page)).toBeVisible();
        await sinDesborde(page, `${ruta} con ${zoom.nombre}`);
      }
      // El botón principal del Estudio sigue visible con la barra fija.
      await page.goto("/estudio/ep12-animal-12");
      await expect(page.getByLabel("Texto")).toBeVisible();
      await expect(page.getByRole("region", { name: "Acciones" })).toBeVisible();
      await sinViolaciones(page);
    });
  }

  for (const ancho of [360, 820, 1440]) {
    test(`${ancho} px: textos muy largos no rompen la disposición`, async ({ page }) => {
      await page.setViewportSize({ width: ancho, height: 900 });
      await page.goto("/estudio/ep12-animal-12");
      const texto = page.getByLabel("Texto");
      await expect(texto).toBeVisible();
      await texto.click();
      // Una «palabra» de 600 caracteres sin espacios y un párrafo largo.
      await texto.pressSequentially(`${"x".repeat(600)} ${"palabra ".repeat(120)}`, { delay: 0 });
      await sinDesborde(page, `texto largo en Estudio a ${ancho} px`);
      await expect(page.getByRole("region", { name: "Acciones" })).toBeVisible();
      // No se guarda: se descarta al salir.
      await page.goto("about:blank");
    });
  }

  test("el calendario y la matriz con títulos largos de episodio siguen sin desbordar a 360 px", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto("/?vista=calendario&mes=2030-01");
    await expect(page.getByRole("heading", { level: 2, name: "enero de 2030" })).toBeVisible();
    await sinDesborde(page, "calendario a 360 px");
    await page.getByRole("button", { name: "Matriz" }).click();
    await sinDesborde(page, "matriz a 360 px");
  });
});
