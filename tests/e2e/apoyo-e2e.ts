/** Utilidades comunes de los specs de endurecimiento (F7). */
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect } from "./fixtures.ts";

export const TEMAS = ["claro", "oscuro"] as const;
export type Tema = (typeof TEMAS)[number];

/** Fija el tema antes de que cargue la página (lo lee `tema.js`). */
export async function conTema(page: Page, tema: Tema) {
  await page.addInitScript((valor) => localStorage.setItem("vp:tema", valor), tema);
}

export async function esperarTema(page: Page, tema: Tema) {
  await expect(page.locator("html")).toHaveAttribute("data-tema", tema);
}

/** Espera a que terminen las animaciones finitas: axe mediría el contraste a mitad de un fundido. */
export async function esperarAnimaciones(page: Page) {
  await page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter((a) => a.effect?.getComputedTiming().iterations !== Number.POSITIVE_INFINITY)
        .map((a) => a.finished.catch(() => undefined)),
    ),
  );
}

/** Resumen legible de las violaciones de axe (reglas, nodos y selectores). */
export async function violacionesAxe(page: Page, contexto?: string): Promise<string[]> {
  await esperarAnimaciones(page);
  let analisis = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa"]);
  if (contexto) analisis = analisis.include(contexto);
  const { violations } = await analisis.analyze();
  return violations.map(
    (v) =>
      `${v.id} (${v.impact}): ${v.help} → ${v.nodes
        .slice(0, 4)
        .map((n) => n.target.join(" "))
        .join(" | ")}`,
  );
}

export async function sinViolaciones(page: Page, contexto?: string) {
  expect(await violacionesAxe(page, contexto), "violaciones de axe").toEqual([]);
}

/** Aprueba un episodio por la API (misma regla que el diálogo): lo deja listo para programar. */
export async function aprobarPorApi(page: Page, id: string) {
  const origen = new URL(page.url() === "about:blank" ? "http://127.0.0.1:8791" : page.url())
    .origin;
  const cabeceras = { Origin: origen, "Content-Type": "application/json" };
  const episodio = await (await page.request.get(`/api/episodios/${id}`)).json();
  if (episodio.aprobacionVigente) return;
  const respuesta = await page.request.post(`/api/episodios/${id}/aprobar`, {
    headers: cabeceras,
    data: { version: episodio.version, huella: episodio.huellaActual, textoDelSi: "sí" },
  });
  expect(respuesta.ok(), `aprobar ${id}`).toBe(true);
}
