/** Movimiento, desplazamiento y avisos en un navegador real (`docs/revision-emil.md`). */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

const abrirNotificaciones = async (page: Page) => {
  await page.goto("/");
  await expect(page.getByTestId("situacion")).toBeVisible();
  await page.getByRole("button", { name: /^Notificaciones/ }).click();
  const panel = page.getByRole("dialog", { name: "Centro de notificaciones" });
  await expect(panel).toBeVisible();
  return panel;
};

const estilo = (el: Element) => {
  const css = getComputedStyle(el);
  return {
    transicion: css.transitionProperty,
    duracion: css.transitionDuration,
    origen: css.transformOrigin,
    caja: `${css.width} ${css.height}`,
  };
};

test("el panel de notificaciones crece desde su botón", async ({ page }) => {
  const panel = await abrirNotificaciones(page);
  const { transicion, origen, caja } = await panel.evaluate(estilo);
  expect(transicion).toContain("scale");
  // Alineado al final del botón: el origen no es el centro del panel.
  expect(Number.parseFloat(origen)).toBeGreaterThan(Number.parseFloat(caja) / 2 + 20);
});

test("con movimiento reducido queda solo el fundido", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  const panel = await abrirNotificaciones(page);
  const { transicion, duracion } = await panel.evaluate(estilo);
  expect(transicion).toBe("opacity");
  expect(duracion).toBe("0.15s");
});

test("en un teléfono, la pila desbordada queda en el 40 % y deja volver a los errores", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 700 });
  // Copiar falla mientras `fallarCopia` esté puesto: así salen errores, que no caducan.
  await page.addInitScript(() => {
    const ventana = window as unknown as { fallarCopia: boolean };
    ventana.fallarCopia = true;
    Object.defineProperty(navigator, "clipboard", {
      value: {
        writeText: () => (ventana.fallarCopia ? Promise.reject(new Error()) : Promise.resolve()),
      },
    });
    document.execCommand = () => false;
  });
  await page.goto("/estudio/ep10-animal-10");
  await expect(page.getByLabel("Texto")).toBeVisible();
  const copiar = async () => {
    await page.getByRole("button", { name: "Más acciones" }).click();
    await page.getByRole("menuitem", { name: "Copiar título de YouTube" }).click();
  };
  // Cuatro errores y cuatro confirmaciones: el máximo, que no cabe sin el límite de alto.
  for (let i = 0; i < 4; i += 1) await copiar();
  await page.evaluate(() => {
    (window as unknown as { fallarCopia: boolean }).fallarCopia = false;
  });
  for (let i = 0; i < 4; i += 1) await copiar();
  await expect(page.getByRole("button", { name: "Cerrar aviso" })).toHaveCount(8);

  const pila = page.getByTestId("pila-avisos");
  const medidas = () =>
    pila.evaluate((el) => ({
      alto: el.clientHeight,
      total: el.scrollHeight,
      desplazado: el.scrollTop,
    }));
  const { alto, total, desplazado } = await medidas();
  expect(alto).toBeLessThanOrEqual(700 * 0.4 + 1);
  expect(total).toBeGreaterThan(alto);
  // Se ve el más nuevo (el final de la pila).
  expect(total - alto - desplazado).toBeLessThanOrEqual(1);

  const volver = page.getByRole("button", { name: "Ver avisos anteriores" });
  await volver.click();
  expect((await medidas()).desplazado).toBe(0);
  await expect(volver).toBeHidden();
  // El foco no se pierde con el botón: queda en el aviso más antiguo.
  await expect(page.getByRole("button", { name: "Cerrar aviso" }).first()).toBeFocused();
});

test("un id largo se lee entero sin puntos suspensivos", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 700 });
  await page.goto("/estudio/ep10-animal-10");
  const titulo = page.getByRole("heading", { level: 1 });
  await expect(titulo).toBeVisible();
  const sobra = await titulo.evaluate((el) => {
    el.textContent = "ep10-un-nombre-de-animal-muy-largo-que-no-cabe-en-una-sola-linea-10";
    return el.scrollWidth - el.clientWidth;
  });
  expect(sobra).toBeLessThanOrEqual(0);
});

test.describe("sin red en el dispositivo", () => {
  test.use({ erroresEsperados: [/net::ERR_INTERNET_DISCONNECTED/] });

  test("la banda de conexión sale aunque el navegador se sepa sin red", async ({
    page,
    context,
  }) => {
    await page.goto("/");
    await expect(page.getByTestId("situacion")).toBeVisible();
    await context.setOffline(true);
    // En reposo se sondea cada 30 s, más los dos reintentos.
    await expect(page.getByText(/lo que ves puede estar desactualizado/)).toBeVisible({
      timeout: 45_000,
    });
    await context.setOffline(false);
    await expect(page.getByText(/lo que ves puede estar desactualizado/)).toBeHidden();
  });
});
