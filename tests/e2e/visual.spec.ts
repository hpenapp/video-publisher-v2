/**
 * Capturas del Estudio, el Panel, Actividad, Conexiones y Entrar en 3 tamaños × 2 temas (`test-results/visual/`) y comprobaciones de
 * disposición. Las capturas no son línea base de píxeles: se abren y se miran a ojo.
 */
import { mkdir } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { aprobarPorApi } from "./apoyo-e2e.ts";
import { expect, test } from "./fixtures.ts";
import { lanzarServidor, type ServidorLanzado } from "./lanzador.ts";

const CARPETA = "test-results/visual";
const TEMAS = ["claro", "oscuro"] as const;
const RUTAS = [
  "/",
  "/?vista=calendario&mes=2030-01",
  "/estudio/ep12-animal-12",
  "/estudio/ep03-animal-3",
  "/actividad",
  "/conexiones",
];

async function abrirConTema(page: Page, ruta: string, tema: (typeof TEMAS)[number]) {
  await page.addInitScript((valor) => localStorage.setItem("vp:tema", valor), tema);
  await page.goto(ruta);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-tema", tema);
}

/** Lo que se ve al abrir y, tras bajar hasta el final, lo que se ve al terminar la página. */
async function capturar(page: Page, nombre: string) {
  await page.screenshot({ path: `${CARPETA}/${nombre}.png` });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await page.waitForTimeout(150);
  await page.screenshot({ path: `${CARPETA}/${nombre}-final.png` });
}

async function esperarVideo(page: Page) {
  const video = page.locator("video");
  await expect(video).toBeVisible();
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.readyState))
    .toBeGreaterThanOrEqual(1);
}

const desborde = (page: Page) =>
  page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));

for (const tema of TEMAS) {
  test(`captura del Estudio, tema ${tema}`, async ({ page }, info) => {
    await mkdir(CARPETA, { recursive: true });
    await abrirConTema(page, "/estudio/ep12-animal-12", tema);
    await expect(page.getByLabel("Texto")).toBeVisible();
    await esperarVideo(page);
    await capturar(page, `estudio-${info.project.name}-${tema}`);
  });

  test(`captura del Estudio en solo lectura, tema ${tema}`, async ({ page }, info) => {
    await mkdir(CARPETA, { recursive: true });
    await abrirConTema(page, "/estudio/ep03-animal-3", tema);
    await expect(page.getByText("Solo lectura").first()).toBeVisible();
    await esperarVideo(page);
    await capturar(page, `estudio-solo-lectura-${info.project.name}-${tema}`);
  });
}

const PAGINAS = [
  {
    nombre: "panel",
    ruta: "/",
    espera: (page: Page) => expect(page.getByTestId("situacion")).toBeVisible(),
  },
  {
    nombre: "panel-calendario",
    ruta: "/?vista=calendario&mes=2030-01",
    espera: (page: Page) =>
      expect(page.getByRole("heading", { level: 2, name: "enero de 2030" })).toBeVisible(),
  },
  {
    nombre: "actividad",
    ruta: "/actividad",
    espera: (page: Page) => expect(page.getByRole("list", { name: "Eventos" })).toBeVisible(),
  },
  {
    nombre: "conexiones",
    ruta: "/conexiones",
    espera: (page: Page) =>
      expect(page.getByRole("region", { name: "Descubrimiento de videos" })).toBeVisible(),
  },
];

for (const tema of TEMAS) {
  for (const { nombre, ruta, espera } of PAGINAS) {
    test(`captura de ${nombre}, tema ${tema}`, async ({ page }, info) => {
      await mkdir(CARPETA, { recursive: true });
      await abrirConTema(page, ruta, tema);
      await espera(page);
      await capturar(page, `${nombre}-${info.project.name}-${tema}`);
    });
  }

  test(`captura del centro de notificaciones abierto, tema ${tema}`, async ({ page }, info) => {
    await mkdir(CARPETA, { recursive: true });
    await abrirConTema(page, "/", tema);
    await page.getByRole("button", { name: /^Notificaciones/ }).click();
    await expect(page.getByRole("dialog", { name: "Centro de notificaciones" })).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${CARPETA}/notificaciones-${info.project.name}-${tema}.png` });
  });
}

test("ninguna ruta desborda en horizontal en el tamaño del proyecto", async ({ page }) => {
  for (const ruta of RUTAS) {
    await page.goto(ruta);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const { scrollWidth, innerWidth } = await desborde(page);
    expect(scrollWidth, `${ruta} a ${innerWidth} px`).toBeLessThanOrEqual(innerWidth);
  }
});

test("ninguna ruta desborda en horizontal a 360 px", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 800 });
  for (const ruta of RUTAS) {
    await page.goto(ruta);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const { scrollWidth, innerWidth } = await desborde(page);
    expect(innerWidth).toBe(360);
    expect(scrollWidth, `${ruta} a 360 px`).toBeLessThanOrEqual(360);
  }
});

const controlesPequenos = (page: Page) => {
  return page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        "button, a[href], select, summary, input:not([type=checkbox]):not([type=radio]), textarea",
      ),
    ]
      .filter((el) => {
        const caja = el.getBoundingClientRect();
        // 1 px = oculto a la vista (el salto al contenido es solo de teclado): no se toca.
        return caja.width > 1 && caja.height > 1 && getComputedStyle(el).visibility !== "hidden";
      })
      .map((el) => ({
        control: `${el.tagName.toLowerCase()} «${(el.getAttribute("aria-label") ?? el.textContent ?? "").trim().slice(0, 30)}»`,
        alto: Math.round(el.getBoundingClientRect().height),
        ancho: Math.round(el.getBoundingClientRect().width),
      }))
      .filter((c) => c.alto < 44 || c.ancho < 44),
  );
};

const TACTILES = [
  {
    ruta: "/estudio/ep12-animal-12",
    espera: (page: Page) => expect(page.getByLabel("Texto")).toBeVisible(),
  },
  { ruta: "/", espera: (page: Page) => expect(page.getByTestId("situacion")).toBeVisible() },
  {
    ruta: "/?vista=calendario&mes=2030-01",
    espera: (page: Page) =>
      expect(page.getByRole("heading", { level: 2, name: "enero de 2030" })).toBeVisible(),
  },
  {
    ruta: "/actividad",
    espera: (page: Page) => expect(page.getByRole("list", { name: "Eventos" })).toBeVisible(),
  },
  {
    ruta: "/conexiones",
    espera: (page: Page) =>
      expect(page.getByRole("region", { name: "Descubrimiento de videos" })).toBeVisible(),
  },
];

for (const { ruta, espera } of TACTILES) {
  test(`en móvil, los controles táctiles de ${ruta} miden al menos 44 px`, async ({ page }) => {
    await page.goto(ruta);
    await espera(page);
    const ancho = (await desborde(page)).innerWidth;
    const pequenos = await controlesPequenos(page);
    if (ancho < 768) expect(pequenos).toEqual([]);
  });
}

test("en móvil, la cabecera cabe en 120 px y el primer episodio no queda enterrado", async ({
  page,
}) => {
  if ((page.viewportSize()?.width ?? 0) >= 768) return;
  // Servidor propio: en el compartido, los specs anteriores dejan alertas y estados que añaden
  // bloques sobre la lista y esta medida dejaría de partir de la siembra.
  const servidor = await lanzarServidor({ puerto: 8798, episodios: 16 });
  try {
    await medirCabeceraYPrimerEpisodio(page, servidor.url);
  } finally {
    await servidor.detener();
  }
});

async function medirCabeceraYPrimerEpisodio(page: Page, url: string) {
  await page.goto(url);
  await expect(page.getByTestId("situacion")).toBeVisible();
  const cabecera = await page.getByRole("banner").boundingBox();
  expect((cabecera?.y ?? 0) + (cabecera?.height ?? 0)).toBeLessThanOrEqual(120);
  const filtros = await page.getByLabel("Buscar episodio").boundingBox();
  expect(filtros?.y).toBeLessThan(844);
  // Solo la lista de episodios: el embudo también nombra los episodios nuevos.
  const lista = page.getByRole("region", { name: /^Episodios/ });
  await expect(lista.getByText("ep01-animal-1", { exact: true })).toBeInViewport();
}

test("al abrir Aprobar, la casilla y los botones se ven sin desplazar", async ({ page }) => {
  await page.goto("/estudio/ep12-animal-12");
  await page.getByRole("button", { name: "Aprobar", exact: true }).click();
  const dialogo = page.getByRole("alertdialog", { name: "Aprobar el episodio" });
  await expect(dialogo.getByLabel("Revisé el video y los textos")).toBeInViewport();
  await expect(dialogo.getByRole("button", { name: "Aprobar" })).toBeInViewport();
});

for (const tema of TEMAS) {
  test(`captura del diálogo Aprobar y del tema ${tema}`, async ({ page }, info) => {
    await mkdir(CARPETA, { recursive: true });
    await abrirConTema(page, "/estudio/ep12-animal-12", tema);
    await page.getByRole("button", { name: "Aprobar", exact: true }).click();
    await expect(page.getByRole("img", { name: "Portada de ep12-animal-12" })).toBeVisible();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${CARPETA}/aprobar-${info.project.name}-${tema}.png` });
  });
}

/** Abre cada diálogo y menú desde su pantalla y lo deja listo para la captura. */
const DIALOGOS: { nombre: string; ruta: string; abrir: (page: Page) => Promise<void> }[] = [
  {
    nombre: "menu-otras",
    ruta: "/estudio/ep03-animal-3",
    abrir: async (page) => {
      await page.getByRole("button", { name: "Más acciones" }).click();
      await expect(page.getByRole("menu")).toBeVisible();
    },
  },
  {
    nombre: "marcar",
    ruta: "/estudio/ep03-animal-3",
    abrir: async (page) => {
      await page.getByRole("button", { name: "Más acciones" }).click();
      await page.getByRole("menuitem", { name: /^Marcar YouTube a mano/ }).click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
    },
  },
  {
    nombre: "restablecer",
    ruta: "/estudio/ep03-animal-3",
    abrir: async (page) => {
      await page.getByRole("button", { name: "Más acciones" }).click();
      await page.getByRole("menuitem", { name: /^Restablecer YouTube/ }).click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
    },
  },
  {
    nombre: "publicar",
    ruta: "/estudio/ep16-animal-16",
    abrir: async (page) => {
      await page.getByRole("button", { name: "Programar / Subir" }).click();
      await page.getByRole("alertdialog").getByLabel("YouTube").check();
      await expect(page.getByRole("button", { name: /^Subir a YouTube/ })).toBeEnabled();
    },
  },
  {
    nombre: "simulacion",
    ruta: "/estudio/ep16-animal-16",
    abrir: async (page) => {
      await page.getByRole("button", { name: "Más acciones" }).click();
      await page.getByRole("menuitem", { name: /Simular/ }).click();
      await expect(page.getByRole("heading", { name: "YouTube" })).toBeVisible();
    },
  },
  {
    nombre: "salida-sin-guardar",
    ruta: "/estudio/ep12-animal-12",
    abrir: async (page) => {
      await page.getByLabel("Texto").fill("Texto sin guardar");
      await page.getByRole("link", { name: "Actividad" }).first().click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
    },
  },
  {
    nombre: "reprogramar",
    ruta: "/",
    abrir: async (page) => {
      await page.getByRole("button", { name: "Reprogramar…" }).click();
      await page.getByLabel("Elegir ep13-animal-13").check();
      await page.getByRole("button", { name: "Reprogramar 1" }).click();
      await expect(page.getByRole("alertdialog")).toBeVisible();
    },
  },
];

for (const tema of TEMAS) {
  for (const { nombre, ruta, abrir } of DIALOGOS) {
    test(`captura de ${nombre}, tema ${tema}`, async ({ page }, info) => {
      await mkdir(CARPETA, { recursive: true });
      await page.goto("/");
      await aprobarPorApi(page, "ep16-animal-16");
      await abrirConTema(page, ruta, tema);
      await abrir(page);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${CARPETA}/${nombre}-${info.project.name}-${tema}.png` });
    });
  }
}

// Entrar solo existe con clave: sin ella `/entrar` redirige al Panel. Usa un servidor aparte.
test.describe("Entrar", () => {
  const HOST = "127.0.0.2";
  const PUERTO = 8795;
  let servidor: ServidorLanzado;
  // Sin sesión, la cabecera recibe 401 y el navegador lo anota en consola.
  test.use({ erroresEsperados: [/401/] });

  test.beforeAll(async () => {
    servidor = await lanzarServidor({
      puerto: PUERTO,
      host: HOST,
      clave: "clave-de-prueba-visual-123",
      hostsPermitidos: `${HOST}:${PUERTO}`,
      episodios: 3,
    });
  });
  test.afterAll(async () => {
    await servidor?.detener();
  });

  const abrir = async (page: Page, tema: (typeof TEMAS)[number]) => {
    await abrirConTema(page, `${servidor.url}/entrar`, tema);
    await expect(page.getByRole("heading", { level: 1, name: "Entrar" })).toBeVisible();
    await expect(page.getByLabel("Clave de acceso")).toBeVisible();
  };

  for (const tema of TEMAS) {
    test(`captura de entrar, tema ${tema}`, async ({ page }, info) => {
      await mkdir(CARPETA, { recursive: true });
      await abrir(page, tema);
      await capturar(page, `entrar-${info.project.name}-${tema}`);
    });
  }

  test("sin desborde a 360 px y con controles táctiles de 44 px en móvil", async ({ page }) => {
    await abrir(page, "claro");
    if ((await desborde(page)).innerWidth < 768) expect(await controlesPequenos(page)).toEqual([]);
    await page.setViewportSize({ width: 360, height: 800 });
    expect((await desborde(page)).scrollWidth).toBeLessThanOrEqual(360);
  });
});
