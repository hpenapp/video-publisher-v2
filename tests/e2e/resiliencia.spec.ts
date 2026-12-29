/**
 * Resiliencia: servidor caído al guardar, recarga durante una subida, éxito parcial e incierto
 * con su resolución y dos pestañas editando el mismo episodio. Usa su propio servidor (puerto
 * 8792, simulador con guion), así que no comparte datos con el resto de los specs.
 */
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { lanzarServidor, type ServidorLanzado } from "./lanzador.ts";

let servidor: ServidorLanzado;

test.beforeAll(async () => {
  servidor = await lanzarServidor({
    puerto: 8792,
    episodios: 10,
    // Instagram «colgado»: tras el punto sin retorno la subida queda en curso hasta apagar.
    guion: JSON.stringify({ youtube: "exito", tiktok: "incierto", instagram: "colgado" }),
  });
});

test.afterAll(async () => {
  await servidor?.detener();
});

const abrir = async (page: Page, id: string) => {
  await page.goto(`${servidor.url}/estudio/${id}`);
  await expect(page.getByRole("heading", { level: 1, name: id })).toBeVisible();
  await expect(page.getByLabel("Texto")).toBeVisible();
};

const escribir = async (page: Page, texto: string) => {
  const campo = page.getByLabel("Texto");
  await campo.click();
  await campo.press("Control+End");
  await campo.pressSequentially(texto);
};

test.describe("Resiliencia", () => {
  test.describe("con el servidor caído", () => {
    // Solo esta prueba corta peticiones a propósito; el resto sigue con vigilancia estricta.
    test.use({ erroresEsperados: [/ERR_CONNECTION_REFUSED/] });
    test("servidor caído al guardar: conserva lo escrito, avisa y guarda al volver", async ({
      page,
    }) => {
      await abrir(page, "ep09-animal-9");
      await escribir(page, " Texto que no se debe perder.");
      const campo = page.getByLabel("Texto");
      const escrito = await campo.inputValue();

      // El servidor «cae»: toda petición de guardado se corta.
      await page.route("**/api/episodios/ep09-animal-9", (ruta) =>
        ruta.request().method() === "PUT" ? ruta.abort("connectionrefused") : ruta.continue(),
      );
      await page.keyboard.press("Control+s");
      await expect(page.getByRole("alert").first()).toBeVisible();
      await expect(page.getByText("Cambios sin guardar")).toBeVisible();
      await expect(campo).toHaveValue(escrito);

      // También sobrevive a recargar: queda un borrador local que se puede recuperar.
      await page.unroute("**/api/episodios/ep09-animal-9");
      await page.reload();
      await expect(page.getByLabel("Texto")).toBeVisible();
      await page.getByRole("button", { name: "Recuperar borrador" }).click();
      await expect(page.getByLabel("Texto")).toHaveValue(escrito);

      // El servidor vuelve: se guarda lo escrito.
      await page.keyboard.press("Control+s");
      await expect(page.getByRole("button", { name: "Guardar" })).toBeHidden();
      const guardado = await (
        await page.request.get(`${servidor.url}/api/episodios/ep09-animal-9`)
      ).json();
      expect(JSON.stringify(guardado.redes)).toContain("Texto que no se debe perder.");
    });
  });

  test("éxito parcial e incierto: YouTube sale, TikTok queda incierto y se resuelve a mano", async ({
    page,
  }) => {
    await abrir(page, "ep10-animal-10");
    await page.getByRole("button", { name: "Aprobar", exact: true }).click();
    const aprobar = page.getByRole("alertdialog", { name: "Aprobar el episodio" });
    await aprobar.getByLabel("Revisé el video y los textos").check();
    await aprobar.getByRole("button", { name: "Aprobar", exact: true }).click();
    await page.getByRole("button", { name: "Programar / Subir" }).click();
    const publicar = page.getByRole("alertdialog", { name: "Programar / Subir" });
    await publicar.getByLabel("YouTube").check();
    await publicar.getByLabel("TikTok").check();
    await publicar.getByRole("button", { name: "Subir a YouTube y TikTok" }).click();
    await expect(publicar).toBeHidden();

    const estadosDeTrabajos = async () => {
      const trabajos = await (await page.request.get(`${servidor.url}/api/trabajos`)).json();
      return Object.fromEntries(
        trabajos.trabajos
          .filter((t: { episodioId: string }) => t.episodioId === "ep10-animal-10")
          .map((t: { red: string; estado: string }) => [t.red, t.estado]),
      );
    };
    await expect
      .poll(estadosDeTrabajos, { timeout: 30_000 })
      .toEqual({ youtube: "exito", tiktok: "incierto" });
    // Recarga con el resultado ya guardado: nada se repite solo y sigue igual.
    await page.reload();
    await expect(page.getByLabel("Texto")).toBeVisible();
    expect(await estadosDeTrabajos()).toEqual({ youtube: "exito", tiktok: "incierto" });
    await page.getByRole("tab", { name: "TikTok" }).click();
    await expect(page.getByText("Revisar", { exact: true }).first()).toBeVisible();

    // Resolución: se comprueba a mano en TikTok y se marca como publicado.
    await page.getByRole("button", { name: "Más acciones" }).click();
    await page.getByRole("menuitem", { name: /^Marcar TikTok a mano/ }).click();
    const marcar = page.getByRole("alertdialog", { name: "Marcar TikTok" });
    await marcar.getByLabel("Publicado").check();
    await marcar
      .getByLabel("Enlace de la publicación (opcional)")
      .fill("https://www.tiktok.com/@cuenta/video/1");
    await marcar.getByRole("button", { name: "Marcar como publicado" }).click();
    await expect(marcar).toBeHidden();
    const resuelto = await (await page.request.get(`${servidor.url}/api/trabajos`)).json();
    expect(
      resuelto.trabajos.find(
        (t: { episodioId: string; red: string }) =>
          t.episodioId === "ep10-animal-10" && t.red === "tiktok",
      ).estado,
    ).toBe("exito");
  });

  test("dos pestañas editando: la segunda recibe el conflicto y puede conservar lo suyo", async ({
    browser,
  }) => {
    const contexto = await browser.newContext({ baseURL: servidor.url });
    const a = await contexto.newPage();
    const b = await contexto.newPage();
    try {
      await abrir(a, "ep09-animal-9");
      await abrir(b, "ep09-animal-9");
      await escribir(a, " [pestaña A]");
      await a.keyboard.press("Control+s");
      await expect(a.getByRole("button", { name: "Guardar" })).toBeHidden();

      await escribir(b, " [pestaña B]");
      await b.keyboard.press("Control+s");
      const conflicto = b.getByRole("alertdialog", {
        name: "El episodio cambió mientras lo editabas",
      });
      await expect(conflicto).toBeVisible();
      await conflicto.getByRole("button", { name: "Mantener lo mío" }).click();
      await expect(conflicto).toBeHidden();
      await expect(b.getByRole("button", { name: "Guardar" })).toBeHidden();

      const final = await (
        await b.request.get(`${servidor.url}/api/episodios/ep09-animal-9`)
      ).json();
      const textos = JSON.stringify(final.redes);
      expect(textos).toContain("[pestaña B]");
    } finally {
      await contexto.close();
    }
  });

  // Al final: la subida colgada ocupa el trabajador en serie hasta apagar el servidor.
  test("recarga durante la subida: el trabajo en curso sigue y no se duplica", async ({ page }) => {
    const publicaciones: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().includes("/publicar")) publicaciones.push(r.url());
    });
    const trabajosDeIg = async () => {
      const trabajos = await (await page.request.get(`${servidor.url}/api/trabajos`)).json();
      return trabajos.trabajos.filter(
        (t: { episodioId: string; red: string }) =>
          t.episodioId === "ep02-animal-2" && t.red === "instagram",
      ) as { estado: string }[];
    };
    await abrir(page, "ep02-animal-2");
    await page.getByRole("button", { name: "Más acciones" }).click();
    await page.getByRole("menuitem", { name: /^Programar \/ Subir/ }).click();
    const publicar = page.getByRole("alertdialog", { name: "Programar / Subir" });
    await publicar.getByLabel("Instagram").check();
    await publicar.getByRole("button", { name: "Publicar ahora en Instagram" }).click();
    await expect(publicar).toBeHidden();
    await expect.poll(async () => (await trabajosDeIg())[0]?.estado).toBe("en_curso");

    // Recarga con la subida colgada en curso (a medias): sigue visible y no se reenvía.
    await page.reload();
    await expect(page.getByRole("status", { name: "Subidas en curso" })).toBeVisible();
    await page.waitForTimeout(2000);
    const despues = await trabajosDeIg();
    expect(despues).toHaveLength(1);
    expect(despues[0]?.estado).toBe("en_curso");
    expect(publicaciones).toHaveLength(1);
  });
});
