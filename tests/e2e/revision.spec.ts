/**
 * Bandeja «Por revisar»: sincronizar desde out/, aceptar con fecha, devolver con nota, aceptar en
 * lote y copiar las correcciones. Usa su propio servidor (puerto 8793, base ya cortada y vacía).
 */
import { appendFile, copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";
import { publicacionMd } from "../apoyo/publicacion-md.ts";
import { sinViolaciones } from "./apoyo-e2e.ts";
import { expect, test } from "./fixtures.ts";
import { lanzarServidor, type ServidorLanzado } from "./lanzador.ts";

let servidor: ServidorLanzado;

test.beforeAll(async () => {
  servidor = await lanzarServidor({ puerto: 8793, episodios: 4, cortado: true });
  // Cuatro carpetas terminadas en out/ (video y portada reales de la raíz sintética).
  for (const [indice, item] of servidor.raiz.cola.items.entries()) {
    const numero = indice + 1;
    const carpeta = `${String(numero).padStart(3, "0")}-animal-${numero}`;
    const destino = path.join(servidor.raiz.raiz, "out", carpeta);
    await mkdir(destino, { recursive: true });
    const video = path.join(destino, `${carpeta}-v1.mp4`);
    await copyFile(path.join(servidor.raiz.raiz, ...item.video.split("/")), video);
    await appendFile(video, `v1-${numero}`);
    await copyFile(
      path.join(servidor.raiz.raiz, ...item.portada.archivo.split("/")),
      path.join(destino, `portada-${carpeta}-1080x1920.png`),
    );
    await servidor.raiz.escribir(`out/${carpeta}/publicacion.md`, publicacionMd(numero));
  }
});

test.afterAll(async () => {
  await servidor?.detener();
});

const ir = (page: Page) => page.goto(`${servidor.url}/revision`);
const tarjeta = (page: Page, id: string) => page.getByRole("listitem", { name: id });

test.describe("Por revisar", () => {
  test("vacío → sincronizar → aceptar con fecha → devolver con nota → lote → correcciones", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"], {
      origin: servidor.url,
    });
    await ir(page);
    await expect(page.getByRole("heading", { level: 1, name: /Por revisar/ })).toBeVisible();
    await expect(page.getByText("No hay episodios por revisar")).toBeVisible();

    // Sincronizar lleva las carpetas confirmadas a la bandeja; todavía no hay episodios.
    await page.getByRole("button", { name: "Sincronizar con out/" }).click();
    await expect(tarjeta(page, "ep01-animal-1")).toBeVisible();
    await expect(tarjeta(page, "ep04-animal-4")).toBeVisible();
    await expect(
      page
        .getByRole("navigation", { name: "Principal" })
        .first()
        .getByText("4 episodios por revisar"),
    ).toBeAttached();
    expect(
      (
        (await (await page.request.get(`${servidor.url}/api/episodios`)).json()) as {
          episodios: unknown[];
        }
      ).episodios,
    ).toHaveLength(0);
    await tarjeta(page, "ep01-animal-1").getByText("Textos por red").click();
    await expect(
      tarjeta(page, "ep01-animal-1").getByRole("region", { name: "Texto de TikTok" }),
    ).toContainText("Texto de TikTok.");
    await sinViolaciones(page);

    // Aceptar con la fecha elegida: el foco queda en el encabezado y el episodio ya es borrador.
    await tarjeta(page, "ep01-animal-1")
      .getByRole("button", { name: "Aceptar", exact: true })
      .click();
    const aceptar = page.getByRole("alertdialog", { name: "Aceptar ep01-animal-1" });
    await expect(aceptar.getByRole("button", { name: "Cancelar" })).toBeFocused();
    await aceptar.getByLabel("Día de salida").fill("2031-02-03");
    await aceptar.getByLabel("Hora (CDMX)").fill("10:30");
    await aceptar.getByRole("button", { name: "Aceptar episodio" }).click();
    await expect(aceptar).toBeHidden();
    await expect(tarjeta(page, "ep01-animal-1")).toBeHidden();
    await expect(page.getByRole("heading", { level: 1, name: /Por revisar/ })).toBeFocused();
    const episodio = (await (
      await page.request.get(`${servidor.url}/api/episodios/ep01-animal-1`)
    ).json()) as { fechaHora: string; redes: Record<string, { estado: string }> };
    expect(episodio.fechaHora).toBe("2031-02-03T10:30:00-06:00");
    expect(Object.values(episodio.redes).map((r) => r.estado)).toEqual(Array(4).fill("borrador"));

    // Devolver exige una nota.
    await tarjeta(page, "ep02-animal-2").getByRole("button", { name: "Devolver" }).click();
    const devolver = page.getByRole("alertdialog", { name: "Devolver ep02-animal-2" });
    await devolver.getByRole("button", { name: "Devolver con nota" }).click();
    await expect(devolver.getByText("Escribe qué hay que corregir.")).toBeVisible();
    await devolver.getByLabel(/Qué hay que corregir/).fill("El video termina cortado.");
    await devolver.getByRole("button", { name: "Devolver con nota" }).click();
    await expect(devolver).toBeHidden();
    const devueltos = page.getByRole("region", { name: /Devueltos/ });
    await expect(devueltos.getByText("El video termina cortado.")).toBeVisible();

    // Una nueva sincronización no lo hace reaparecer.
    await page.getByRole("button", { name: "Sincronizar con out/" }).click();
    await expect(page.getByText(/En la bandeja: 2\./)).toBeVisible();
    await expect(tarjeta(page, "ep02-animal-2")).toBeHidden();

    // Texto para content-creator.
    await devueltos
      .getByRole("button", { name: "Copiar correcciones para content-creator" })
      .click();
    await expect(page.getByText(/Correcciones copiadas/)).toBeVisible();
    const copiado = await page.evaluate(() => navigator.clipboard.readText());
    expect(copiado).toContain("out/002-animal-2/");
    expect(copiado).toContain("Nota: El video termina cortado.");
    expect(copiado).toContain("Confirmado: sí");

    // Lote: se eligen los dos que quedan y se aceptan con su fecha propuesta.
    await page.getByRole("button", { name: "Elegir todos" }).click();
    await page.getByRole("button", { name: "Aceptar elegidos (2)" }).click();
    const lote = page.getByRole("alertdialog", { name: "Aceptar 2 episodios" });
    await lote.getByRole("button", { name: "Aceptar todos" }).click();
    await expect(lote).toBeHidden();
    await expect(page.getByText("No hay episodios por revisar")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: /Por revisar/ })).toBeFocused();
    const lista = (await (await page.request.get(`${servidor.url}/api/episodios`)).json()) as {
      episodios: { id: string }[];
    };
    expect(lista.episodios.map((e) => e.id).sort()).toEqual([
      "ep01-animal-1",
      "ep03-animal-3",
      "ep04-animal-4",
    ]);

    // El aceptado se abre en el Estudio como cualquier borrador.
    await page.goto(`${servidor.url}/estudio/ep03-animal-3`);
    await expect(page.getByRole("heading", { level: 1, name: "ep03-animal-3" })).toBeVisible();
  });
});
