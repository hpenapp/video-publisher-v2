import { appendFile, copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { expect, raizDeContenido, test } from "./fixtures.ts";

/** Cambio «hecho en v1» sobre la carpeta de contenido sintética (nunca `../content-creator`). */
async function editarColaV1(cambiar: (cola: { items: Record<string, unknown>[] }) => void) {
  const ruta = path.join(raizDeContenido(), "projects", "publicacion", "cola.json");
  const cola = JSON.parse(await readFile(ruta, "utf8")) as { items: Record<string, unknown>[] };
  cambiar(cola);
  await writeFile(ruta, `${JSON.stringify(cola, null, 2)}\n`);
}

async function colocarVideo(slug: string, version: number, copiaDe: string, extra: string) {
  const origen = path.join(raizDeContenido(), "projects", copiaDe, "out", `${copiaDe}-v1.mp4`);
  const carpeta = path.join(raizDeContenido(), "out", slug);
  await mkdir(carpeta, { recursive: true });
  const destino = path.join(carpeta, `${slug}-v${version}.mp4`);
  await copyFile(origen, destino);
  // Bytes añadidos al final: sigue siendo un mp4 que reproduce, pero con otro hash.
  await appendFile(destino, extra);
}

test.describe("Conexiones", () => {
  test("cada red con su estado, las variables solo por nombre y las instrucciones", async ({
    page,
  }) => {
    await page.goto("/conexiones");
    await expect(page.getByRole("heading", { level: 1, name: "Conexiones" })).toBeVisible();
    await expect(
      page.getByText("Simulador: las subidas son de mentira y no llegan a ninguna red.", {
        exact: true,
      }),
    ).toBeVisible();
    for (const red of ["YouTube", "TikTok", "Instagram", "Facebook"]) {
      const tarjeta = page.getByRole("region", { name: red, exact: true });
      await expect(tarjeta).toBeVisible();
      // Sin credenciales en el entorno de pruebas: falta todo, y se ve en texto y no solo en color.
      await expect(tarjeta.getByText("Sin configurar", { exact: true })).toBeVisible();
      await expect(tarjeta.getByText(/falta · obligatoria/).first()).toBeVisible();
      await expect(tarjeta.getByRole("button", { name: `Comprobar ${red}` })).toHaveCount(0);
    }
    await expect(
      page
        .getByRole("region", { name: "TikTok", exact: true })
        .locator("code", { hasText: "TIKTOK_ACCESS_TOKEN" }),
    ).toBeVisible();
    await page.getByRole("heading", { name: "Corte definitivo" }).click();
    await expect(page.getByText("npm run corte -- --confirmar CORTE-DEFINITIVO")).toBeVisible();
  });

  test("sincronizar desde v1: vista previa, confirmación y resultado; el HTML de la bitácora de v1 sale como texto", async ({
    page,
  }) => {
    const malicioso = '<img src=x onerror="window.hackeado=true">';
    await editarColaV1((cola) => {
      const item = cola.items.find((i) => i.id === "ep14-animal-14") as {
        redes: { youtube: { texto: string } };
      };
      item.redes.youtube.texto += " (editado en v1)";
    });
    await appendFile(
      path.join(raizDeContenido(), "projects", "publicacion", "bitacora.jsonl"),
      `${JSON.stringify({ ts: "2030-01-10T10:00:00-06:00", evento: malicioso, id: "ep14-animal-14" })}\n`,
    );

    await page.goto("/conexiones");
    const seccion = page.getByRole("region", { name: "Sincronizar desde v1" });
    await expect(seccion.getByText(/Se actualizarán:.*ep14-animal-14 · contenido/)).toBeVisible();
    await seccion.getByRole("button", { name: "Sincronizar", exact: true }).click();
    const dialogo = page.getByRole("alertdialog", { name: "Sincronizar desde v1" });
    await expect(dialogo.getByRole("button", { name: "Cancelar" })).toBeFocused();
    await dialogo.getByRole("button", { name: "Sincronizar ahora" }).click();
    await expect(dialogo).toBeHidden();
    await expect(page.getByText("Sincronizado desde v1.")).toBeVisible();
    await expect(seccion.getByText(/Todo está al día/)).toBeVisible();

    // El cambio de v1 llegó al Estudio.
    await page.goto("/estudio/ep14-animal-14");
    await expect(page.getByLabel("Texto")).toHaveValue(/\(editado en v1\)/);

    // Y el evento de v1 con HTML se ve como texto, sin crear ningún elemento.
    await page.goto("/actividad");
    const lista = page.getByRole("list", { name: "Eventos" });
    await expect(lista.getByText(`Evento «${malicioso}» de v1`, { exact: false })).toBeVisible();
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    expect(
      await page.evaluate(() => (window as unknown as { hackeado?: boolean }).hackeado),
    ).toBeUndefined();
  });

  test("descubrimiento: crear un episodio nuevo y luego usar la versión v2 de su video", async ({
    page,
  }) => {
    await colocarVideo("017-nuevo-video", 1, "animal-2", "v1");
    await page.goto("/conexiones");
    const seccion = page.getByRole("region", { name: "Descubrimiento de videos" });
    await seccion
      .getByRole("button", { name: "Crear episodio con 017-nuevo-video-v1.mp4" })
      .click();

    const crear = page.getByRole("alertdialog", { name: "Nuevo episodio" });
    await expect(crear.getByRole("button", { name: "Cancelar" })).toBeFocused();
    await expect(crear.getByLabel("Video")).toHaveValue(
      "out/017-nuevo-video/017-nuevo-video-v1.mp4",
    );
    await crear.getByRole("button", { name: "Crear episodio" }).click();
    await expect(page).toHaveURL(/\/estudio\/ep17-nuevo-video$/);
    await expect(page.getByRole("heading", { level: 1, name: "ep17-nuevo-video" })).toBeVisible();
    // Nace como borrador con los textos vacíos: lo primero es corregir.
    await expect(page.getByRole("button", { name: "Corregir" })).toBeVisible();

    // Aparece una versión nueva de ese video: se ofrece usarla, avisando de la invalidación.
    await colocarVideo("017-nuevo-video", 2, "animal-2", "v2");
    await page.goto("/conexiones");
    await page
      .getByRole("region", { name: "Descubrimiento de videos" })
      .getByRole("button", { name: "Usar v2 del video de ep17-nuevo-video" })
      .click();
    const cambiar = page.getByRole("alertdialog", { name: "Usar v2 del video" });
    await expect(cambiar.getByText(/invalida la aprobación/)).toBeVisible();
    await cambiar.getByRole("button", { name: "Usar esta versión" }).click();
    await expect(cambiar).toBeHidden();
    await expect(page.getByText(/ep17-nuevo-video ahora usa v2\./)).toBeVisible();
    await expect(
      page
        .getByRole("region", { name: "Descubrimiento de videos" })
        .getByText(/Ningún episodio tiene una versión más nueva/),
    ).toBeVisible();
  });
});
