import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { Page } from "@playwright/test";
import { sinViolaciones } from "./apoyo-e2e.ts";
import { expect, test } from "./fixtures.ts";
import { lanzarServidor, type ServidorLanzado } from "./lanzador.ts";

const abrir = async (page: Page, id: string) => {
  await page.goto(`/estudio/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: id })).toBeVisible();
  await expect(page.getByLabel("Texto")).toBeVisible();
};

const confirmarAprobacion = async (page: Page) => {
  await page.getByRole("button", { name: "Aprobar", exact: true }).click();
  const dialogo = page.getByRole("alertdialog", { name: "Aprobar el episodio" });
  await expect(dialogo.getByRole("button", { name: "Cancelar" })).toBeFocused();
  await dialogo.getByLabel("Revisé el video y los textos").check();
  await dialogo.getByRole("button", { name: "Aprobar", exact: true }).click();
  await expect(dialogo).toBeHidden();
  await expect(page.getByRole("button", { name: "Programar / Subir" })).toBeVisible();
};

const añadirAlTexto = async (page: Page, texto: string) => {
  const campo = page.getByLabel("Texto");
  await campo.click();
  await campo.press("Control+End");
  await campo.pressSequentially(texto);
};

test.describe("Estudio", () => {
  test("editar → guardar → aprobar → simular → subir → recargar a mitad → termina y queda en solo lectura", async ({
    page,
  }) => {
    await abrir(page, "ep09-animal-9");
    await añadirAlTexto(page, " Editado en la prueba.");
    await expect(page.getByText("Cambios sin guardar")).toBeVisible();
    await page.keyboard.press("Control+s");
    await expect(page.getByRole("button", { name: "Guardar" })).toBeHidden();
    await expect(page.getByRole("button", { name: "Aprobar", exact: true })).toBeVisible();

    await confirmarAprobacion(page);

    await page.getByRole("button", { name: "Más acciones" }).click();
    await page.getByRole("menuitem", { name: /Simular/ }).click();
    const simulacion = page.getByRole("alertdialog", { name: "Simulación" });
    await expect(simulacion.getByRole("heading", { name: "YouTube" })).toBeVisible();
    await simulacion.getByRole("button", { name: "Cerrar" }).click();

    await page.getByRole("button", { name: "Programar / Subir" }).click();
    const publicar = page.getByRole("alertdialog", { name: "Programar / Subir" });
    for (const casilla of await publicar.getByRole("checkbox").all()) {
      await expect(casilla).not.toBeChecked();
    }
    await publicar.getByLabel("YouTube").check();
    await publicar.getByLabel("TikTok").check();
    const subir = publicar.getByRole("button", { name: "Subir a YouTube y TikTok" });
    await expect(subir).toBeEnabled();
    await subir.click();
    await expect(publicar).toBeHidden();

    // A mitad de la subida: recargar no la interrumpe y el marco la sigue mostrando.
    await page.reload();
    await expect(page.getByRole("status", { name: "Subidas en curso" })).toBeVisible();

    await expect(page.getByRole("status", { name: "Subidas en curso" })).toBeHidden({
      timeout: 30_000,
    });
    await expect(page.getByText("Solo lectura").first()).toBeVisible();
    await expect(page.getByLabel("Texto")).toHaveAttribute("readonly", "");
    await expect(page.getByLabel("Texto")).not.toBeDisabled();
    await expect(page.getByRole("button", { name: "Guardar" })).toBeHidden();
  });

  test("editar un aprobado invalida la aprobación", async ({ page }) => {
    await abrir(page, "ep10-animal-10");
    await confirmarAprobacion(page);

    await añadirAlTexto(page, " Cambio posterior.");
    await page.getByRole("button", { name: "Guardar" }).click();
    await expect(page.getByText(/La aprobación quedó sin efecto/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Aprobar", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Programar / Subir" })).toBeHidden();
  });

  test("el video reproduce y adelanta (HTTP 206)", async ({ page }) => {
    const parcial = page.waitForResponse(
      (r) => /\/media\/ep11-animal-11\/video/.test(r.url()) && r.status() === 206,
    );
    await abrir(page, "ep11-animal-11");
    expect((await parcial).status()).toBe(206);

    const video = page.locator("video");
    const leer = <T>(f: (v: HTMLVideoElement) => T) => video.evaluate(f);
    await expect(video).toHaveAttribute("playsinline", "");
    await expect(video).toHaveAttribute("preload", "metadata");
    await expect(video).toHaveAttribute("poster", /\/media\/ep11-animal-11\/portada/);
    await expect.poll(() => leer((v) => v.readyState)).toBeGreaterThanOrEqual(1);
    expect(await leer((v) => v.duration)).toBeGreaterThan(1.5);

    // Adelantar pide otro trozo con Range.
    await leer((v) => {
      v.currentTime = 1.2;
    });
    await expect.poll(() => leer((v) => v.currentTime)).toBeGreaterThanOrEqual(1.1);

    // Reproducir avanza el tiempo.
    await video.evaluate(async (v: HTMLVideoElement) => {
      v.muted = true;
      v.currentTime = 0;
      await v.play();
    });
    await expect.poll(() => leer((v) => v.currentTime)).toBeGreaterThan(0.2);

    const rango = await page.request.get("/media/ep11-animal-11/video", {
      headers: { Range: "bytes=10-99" },
    });
    expect(rango.status()).toBe(206);
    expect(rango.headers()["content-range"]).toMatch(/^bytes 10-99\//);
    expect(rango.headers()["accept-ranges"]).toBe("bytes");
    expect((await rango.body()).length).toBe(90);
  });

  test("cambiar de episodio con cambios sin guardar pide decidir", async ({ page }) => {
    await abrir(page, "ep13-animal-13");
    await añadirAlTexto(page, " sin guardar");
    await page
      .getByRole("complementary", { name: "Episodios" })
      .getByRole("link", { name: /ep14-animal-14/ })
      .click();
    const dialogo = page.getByRole("alertdialog", { name: "Tienes cambios sin guardar" });
    await expect(dialogo.getByRole("button", { name: "Seguir editando" })).toBeFocused();
    await dialogo.getByRole("button", { name: "Descartar y salir" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "ep14-animal-14" })).toBeVisible();
  });
});

test.describe("Estudio: eliminar episodio", () => {
  // Servidor propio (puerto 8796): borrar no toca los episodios que comparten los demás specs.
  let servidor: ServidorLanzado;
  test.beforeAll(async () => {
    servidor = await lanzarServidor({ puerto: 8796, episodios: 10 });
  });
  test.afterAll(async () => {
    await servidor?.detener();
  });

  test("Otras → Eliminar episodio… quita el episodio de la lista", async ({ page }) => {
    const id = "ep09-animal-9";
    await page.goto(`${servidor.url}/estudio/${id}`);
    await expect(page.getByRole("heading", { level: 1, name: id })).toBeVisible();
    const lista = page.getByRole("complementary", { name: "Episodios" });
    await expect(lista.getByRole("link", { name: new RegExp(id) })).toBeVisible();
    await añadirAlTexto(page, " sin guardar");

    await page.getByRole("button", { name: "Más acciones" }).click();
    await page.getByRole("menuitem", { name: /Eliminar episodio/ }).click();
    const dialogo = page.getByRole("alertdialog", { name: `Eliminar ${id}` });
    await expect(dialogo.getByRole("button", { name: "Cancelar" })).toBeFocused();
    await sinViolaciones(page);

    const confirmar = dialogo.getByRole("button", { name: "Eliminar episodio" });
    await expect(confirmar).toBeDisabled();
    await dialogo.getByLabel("Entiendo que se borrará de la cola de v2").check();
    await confirmar.click();

    await expect(page.getByText(/^Episodio eliminado/)).toBeVisible();
    await expect(page.getByRole("alertdialog")).toBeHidden();
    await expect(page.getByRole("heading", { level: 1, name: id })).toBeHidden();
    await expect(lista.getByRole("link").first()).toBeVisible();
    await expect(lista.getByRole("link", { name: new RegExp(id) })).toHaveCount(0);
  });
});

test.describe("Estudio: portada nueva en out/", () => {
  // Servidor propio (puerto 8797): escribir en `out/` no afecta a los demás specs.
  let servidor: ServidorLanzado;
  test.beforeAll(async () => {
    servidor = await lanzarServidor({ puerto: 8797, episodios: 10 });
  });
  test.afterAll(async () => {
    await servidor?.detener();
  });

  test("avisa y con un clic usa la portada de out/ sin caché vieja", async ({ page }) => {
    const id = "ep09-animal-9";
    const anterior = servidor.raiz.cola.items[8]?.portada.archivo ?? "";
    const nueva = "out/009-animal-9/portada-009-animal-9-1080x1920.png";
    const sha = (datos: Buffer) => createHash("sha256").update(datos).digest("hex");
    const bytesViejos = await readFile(path.join(servidor.raiz.raiz, ...anterior.split("/")));
    // Bytes extra tras el final del PNG: sigue siendo válida, con otro hash.
    const bytesNuevos = Buffer.concat([bytesViejos, Buffer.from("portada nueva")]);
    const destino = path.join(servidor.raiz.raiz, ...nueva.split("/"));
    await mkdir(path.dirname(destino), { recursive: true });
    await writeFile(destino, bytesNuevos);

    await page.goto(`${servidor.url}/estudio/${id}`);
    await expect(page.getByRole("heading", { level: 1, name: id })).toBeVisible();
    await page.getByRole("button", { name: "Portada", exact: true }).click();
    const imagen = page.getByRole("img", { name: `Portada de ${id}` });
    await expect(imagen).toHaveAttribute("src", new RegExp(`\\?v=${sha(bytesViejos)}$`));

    await expect(page.getByText("Hay una portada nueva en out/")).toBeVisible();
    await expect(page.getByText(`Portada: ${nueva}`)).toBeVisible();
    await sinViolaciones(page);

    await page.getByRole("button", { name: "Usar portada de out/" }).click();
    await expect(page.getByText("Hay una portada nueva en out/")).toBeHidden();
    await expect(imagen).toHaveAttribute("src", new RegExp(`\\?v=${sha(bytesNuevos)}$`));
    await expect.poll(() => imagen.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1080);
    await page.getByText("Cambiar video o portada").click();
    await expect(page.getByLabel("Portada", { exact: true })).toHaveValue(nueva);
    await sinViolaciones(page);
  });
});
