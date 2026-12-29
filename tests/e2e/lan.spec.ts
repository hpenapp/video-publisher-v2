/**
 * LAN: con clave y host permitido el servidor exige entrar, responde 401 sin cookie, rechaza un
 * `Host` ajeno con 403 y «Copiar» funciona sin `navigator.clipboard` (HTTP de la red local).
 *
 * Seguridad de la prueba: el servidor escucha en `127.0.0.2` (bucle local, otra dirección de la
 * misma máquina), nunca en `0.0.0.0`; no queda expuesto a ningún otro equipo.
 */
import http from "node:http";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { lanzarServidor, type ServidorLanzado } from "./lanzador.ts";

const CLAVE = "clave-de-prueba-lan-123";
const HOST = "127.0.0.2";
const PUERTO = 8793;
let servidor: ServidorLanzado;

test.beforeAll(async () => {
  servidor = await lanzarServidor({
    puerto: PUERTO,
    host: HOST,
    clave: CLAVE,
    hostsPermitidos: `${HOST}:${PUERTO}`,
    episodios: 10,
  });
});

test.afterAll(async () => {
  await servidor?.detener();
});

/** Petición cruda: permite fijar el `Host` (fetch no deja). */
function pedir(ruta: string, cabeceras: Record<string, string> = {}) {
  return new Promise<{ estado: number; cuerpo: string }>((resolver, rechazar) => {
    const peticion = http.request(
      { host: HOST, port: PUERTO, path: ruta, method: "GET", headers: cabeceras },
      (respuesta) => {
        let cuerpo = "";
        respuesta.on("data", (trozo) => {
          cuerpo += trozo;
        });
        respuesta.on("end", () => resolver({ estado: respuesta.statusCode ?? 0, cuerpo }));
      },
    );
    peticion.on("error", rechazar);
    peticion.end();
  });
}

/**
 * Entra con la clave y, desde ese momento, anota toda respuesta 401 del navegador. Devuelve una
 * función que entrega las anotadas: tras entrar no debe haber ninguna.
 */
async function entrarYVigilar(page: Page, ir = true) {
  if (ir) await page.goto(`${servidor.url}/entrar`);
  await page.getByLabel("Clave de acceso").fill(CLAVE);
  await page.getByRole("button", { name: "Entrar" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Panel" })).toBeVisible();
  const anotadas: string[] = [];
  page.on("response", (r) => {
    if (r.status() === 401) anotadas.push(new URL(r.url()).pathname);
  });
  return () => anotadas;
}

test.describe("LAN", () => {
  test("sin cookie: 401 en la API y en los medios; /api/salud sigue público", async () => {
    expect((await pedir("/api/salud")).estado).toBe(200);
    for (const ruta of [
      "/api/episodios",
      "/api/resumen",
      "/api/bitacora",
      "/media/ep09-animal-9/video",
    ]) {
      const { estado, cuerpo } = await pedir(ruta);
      expect(estado, ruta).toBe(401);
      expect(cuerpo).not.toContain('ep09-animal-9"');
    }
  });

  test("un Host ajeno recibe 403 aunque la petición sea válida", async () => {
    for (const host of ["evil.example:8793", "192.168.1.50:8793", `${HOST}:9999`]) {
      expect((await pedir("/api/salud", { Host: host })).estado, host).toBe(403);
    }
    expect((await pedir("/api/salud", { Host: `${HOST}:${PUERTO}` })).estado).toBe(200);
  });

  test.describe("en el navegador", () => {
    // Antes de entrar, las consultas iniciales reciben 401 y el navegador los anota en consola:
    // se tolera solo aquí, y cada prueba exige que no haya ninguno tras entrar.
    test.use({ erroresEsperados: [/status of 401/] });

    test("la interfaz exige entrar; la clave incorrecta no entra y la correcta sí", async ({
      page,
    }) => {
      await page.goto(`${servidor.url}/`);
      await expect(page).toHaveURL(/\/entrar$/);
      await page.getByLabel("Clave de acceso").fill("clave-equivocada-123");
      await page.getByRole("button", { name: "Entrar" }).click();
      await expect(page.getByRole("alert")).toBeVisible();
      await expect(page).toHaveURL(/\/entrar$/);

      const sin401 = await entrarYVigilar(page);

      const cookies = await page.context().cookies(servidor.url);
      const sesion = cookies.find((c) => c.name === "vp_sesion");
      expect(sesion?.httpOnly).toBe(true);
      expect(sesion?.sameSite).toBe("Strict");
      // La clave nunca llega al navegador (ni en el DOM ni en el almacenamiento).
      expect(await page.content()).not.toContain(CLAVE);
      expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain(CLAVE);
      // Ya con sesión, ninguna petición debe volver a recibir 401.
      await page.getByRole("link", { name: "Actividad" }).first().click();
      await expect(page.getByRole("heading", { level: 1, name: "Actividad" })).toBeVisible();
      expect(sin401()).toEqual([]);
    });

    test("copiar funciona sin navigator.clipboard (contexto no seguro)", async ({ page }) => {
      // El navegador trata 127.0.0.0/8 como seguro; se quita la API para reproducir HTTP de LAN.
      await page.addInitScript(() => {
        Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
      });
      await page.goto(`${servidor.url}/entrar`);
      const sin401 = await entrarYVigilar(page, false);

      await page.goto(`${servidor.url}/estudio/ep09-animal-9`);
      await expect(page.getByLabel("Texto")).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard)).toBeUndefined();
      await page.getByRole("button", { name: "Más acciones" }).click();
      await page.getByRole("menuitem", { name: /^Copiar texto de YouTube/ }).click();
      await expect(page.getByText("Texto de YouTube copiado.")).toBeVisible();
      expect(sin401()).toEqual([]);
    });

    test("el video se reproduce con la sesión de LAN (Range con cookie)", async ({ page }) => {
      const sin401 = await entrarYVigilar(page);
      const rango = await page.request.get(`${servidor.url}/media/ep09-animal-9/video`, {
        headers: { Range: "bytes=0-99" },
      });
      expect(rango.status()).toBe(206);
      expect(sin401()).toEqual([]);
    });
  });
});
