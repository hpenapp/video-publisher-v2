/** API de publicaciones externas: listar, sincronizar y vincular un post de Zernio a un episodio. */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  ResultadoSincronizarExternos,
  ResultadoVincularExterno,
  VistaExternos,
} from "../../src/compartido/externos.ts";
import type { PanelMetricas } from "../../src/compartido/metricas.ts";
import type { EstadoRed } from "../../src/compartido/tipos.ts";
import { crearCasosExternos } from "../../src/server/casos/externos.ts";
import { crearCasosMetricas } from "../../src/server/casos/metricas.ts";
import { crearClienteExternos, crearPublicadores } from "../../src/server/publicadores/indice.ts";
import { crearLectorEntorno } from "../../src/server/puertos/entorno.ts";
import { codigoDe, crearAppPrueba } from "../apoyo/app.ts";
import { AHORA } from "../apoyo/fabricas.ts";
import { CLAVE_ZERNIO, crearPlataforma, type Plataforma } from "../apoyo/plataformas.ts";

let plataforma: Plataforma;
beforeEach(async () => {
  plataforma = await crearPlataforma();
});
afterEach(() => plataforma.cerrar());

const reloj = { ahora: () => AHORA };

/** La app corre en `simulador` (externos en memoria) con publicadores reales sobre la API falsa. */
async function montar(env: Record<string, string> = { VP_PUBLICACION: "simulador" }) {
  const publicadores = crearPublicadores({
    modo: "real",
    lector: crearLectorEntorno({ ZERNIO_API_KEY: CLAVE_ZERNIO }),
    reloj,
    destinos: plataforma.destinos,
  });
  const app = await crearAppPrueba({ env, publicadores });
  return app;
}
type Montaje = Awaited<ReturnType<typeof montar>>;

async function dejarEn(
  app: Montaje,
  n: number,
  red: "instagram" | "tiktok",
  cambios: { estado: EstadoRed; idRemoto?: string | null; texto?: string },
) {
  await app.almacen.transaccion(async (tx) => {
    const episodio = await tx.episodios.obtener(app.idDe(n));
    if (!episodio) throw new Error("falta el episodio");
    const redes = { ...episodio.redes, [red]: { ...episodio.redes[red], ...cambios } };
    await tx.episodios.actualizar({ ...episodio, redes }, episodio.version);
  });
}

const vincular = (app: Montaje, cuerpo: unknown) =>
  app.pedir("POST", "/api/metricas/externos/vincular", { cuerpo });

describe("GET /api/metricas/externos", () => {
  it("lista pendientes y posts, sin los ya vinculados", async () => {
    const app = await montar();
    await dejarEn(app, 9, "instagram", { estado: "publicado" });
    await dejarEn(app, 8, "instagram", { estado: "publicado", idRemoto: "sim-ext-instagram-1" });
    await dejarEn(app, 7, "tiktok", { estado: "borrador" });
    const respuesta = await app.pedir("GET", "/api/metricas/externos");
    expect(respuesta.statusCode).toBe(200);
    const vista = respuesta.json<VistaExternos>();
    expect(vista).toMatchObject({ modo: "simulador", disponible: true, errores: {} });
    expect(vista.pendientes.map((p) => [p.episodioId, p.red])).toEqual(
      expect.arrayContaining([[app.idDe(9), "instagram"]]),
    );
    expect(
      vista.pendientes.some((p) => p.episodioId === app.idDe(8) && p.red === "instagram"),
    ).toBe(false);
    expect(vista.pendientes.some((p) => p.episodioId === app.idDe(7) && p.red === "tiktok")).toBe(
      false,
    );
    expect(vista.posts.instagram.map((p) => p.id)).not.toContain("sim-ext-instagram-1");
    expect(vista.posts.tiktok.length).toBeGreaterThan(0);
  });

  it("en modo desactivada no hay nada disponible", async () => {
    const app = await montar({ VP_PUBLICACION: "desactivada" });
    await dejarEn(app, 9, "instagram", { estado: "publicado" });
    const vista = (await app.pedir("GET", "/api/metricas/externos")).json<VistaExternos>();
    expect(vista).toEqual({
      modo: "desactivada",
      disponible: false,
      pendientes: [],
      posts: { instagram: [], tiktok: [] },
      errores: {},
    });
  });

  it("exige sesión", async () => {
    const app = await crearAppPrueba({ env: { VP_ACCESO_CLAVE: "clave-de-prueba-larga-1234" } });
    for (const [metodo, url] of [
      ["GET", "/api/metricas/externos"],
      ["POST", "/api/metricas/externos/sincronizar"],
      ["POST", "/api/metricas/externos/vincular"],
    ] as const) {
      expect([url, (await app.pedir(metodo, url, { cuerpo: {} })).statusCode]).toEqual([url, 401]);
    }
  });
});

describe("POST /api/metricas/externos/sincronizar", () => {
  it("inicia las dos redes, o solo una", async () => {
    const app = await montar();
    const todas = await app.pedir("POST", "/api/metricas/externos/sincronizar", { cuerpo: {} });
    expect(todas.json<ResultadoSincronizarExternos>()).toEqual({
      iniciadas: ["instagram", "tiktok"],
      modo: "simulador",
      errores: {},
    });
    const una = await app.pedir("POST", "/api/metricas/externos/sincronizar", {
      cuerpo: { red: "tiktok" },
    });
    expect(una.json<ResultadoSincronizarExternos>().iniciadas).toEqual(["tiktok"]);
  });
  it("rechaza una red desconocida o campos de más", async () => {
    const app = await montar();
    for (const cuerpo of [{ red: "youtube" }, { red: "tiktok", extra: 1 }]) {
      const r = await app.pedir("POST", "/api/metricas/externos/sincronizar", { cuerpo });
      expect([r.statusCode, codigoDe(r)]).toEqual([400, "datos_invalidos"]);
    }
  });
  it("en desactivada no inicia nada", async () => {
    const app = await montar({ VP_PUBLICACION: "desactivada" });
    const r = await app.pedir("POST", "/api/metricas/externos/sincronizar", { cuerpo: {} });
    expect(r.json<ResultadoSincronizarExternos>()).toEqual({
      iniciadas: [],
      modo: "desactivada",
      errores: {},
    });
  });
});

describe("POST /api/metricas/externos/vincular", () => {
  it("vincula, registra el evento y la lectura real de Zernio deja Analytics en `ok`", async () => {
    const app = await montar();
    await dejarEn(app, 9, "instagram", { estado: "publicado" });
    const antes = (await app.pedir("GET", "/api/metricas?dias=7")).json<PanelMetricas>();
    expect(antes.redes.find((r) => r.red === "instagram")?.estado).not.toBe("ok");

    const r = await vincular(app, {
      episodioId: app.idDe(9),
      red: "instagram",
      idRemoto: "ext-1",
      url: "https://www.instagram.com/reel/ABC123/",
    });
    expect(r.statusCode).toBe(200);
    expect(r.json<ResultadoVincularExterno>()).toEqual({
      episodioId: app.idDe(9),
      red: "instagram",
      idRemoto: "ext-1",
      url: "https://www.instagram.com/reel/ABC123/",
      lecturas: expect.any(Number),
    });
    expect(r.json<ResultadoVincularExterno>().lecturas).toBeGreaterThanOrEqual(1);
    expect((await app.guardado(9)).redes.instagram).toMatchObject({
      estado: "publicado",
      idRemoto: "ext-1",
    });
    expect(plataforma.de("zernio:metricas")[0]?.ruta).toContain("postId=ext-1");
    const eventos = await app.eventos("vinculacion-externa");
    expect(eventos).toHaveLength(1);
    expect(eventos[0]).toMatchObject({ episodioId: app.idDe(9), red: "instagram" });
    const panel = (await app.pedir("GET", "/api/metricas?dias=7")).json<PanelMetricas>();
    expect(panel.redes.find((red) => red.red === "instagram")?.estado).toBe("ok");
  });

  it("solo consulta las métricas del episodio recién vinculado", async () => {
    const app = await montar();
    await dejarEn(app, 8, "instagram", { estado: "publicado", idRemoto: "ext-previo" });
    await dejarEn(app, 9, "instagram", { estado: "publicado" });
    const r = await vincular(app, { episodioId: app.idDe(9), red: "instagram", idRemoto: "ext-1" });
    expect(r.json<ResultadoVincularExterno>().lecturas).toBe(1);
    const consultas = plataforma.de("zernio:metricas");
    expect(consultas).toHaveLength(1);
    expect(consultas[0]?.ruta).toContain("postId=ext-1");
  });

  it("acepta una url de hasta 2048 caracteres y rechaza una más larga", async () => {
    const app = await montar();
    await dejarEn(app, 9, "tiktok", { estado: "publicado" });
    const base = "https://www.tiktok.com/v/";
    const cuerpo = { episodioId: app.idDe(9), red: "tiktok", idRemoto: "x" };
    const larga = await vincular(app, { ...cuerpo, url: base.padEnd(2049, "a") });
    expect([larga.statusCode, codigoDe(larga)]).toEqual([400, "datos_invalidos"]);
    const justa = await vincular(app, { ...cuerpo, url: base.padEnd(2048, "a") });
    expect(justa.statusCode).toBe(200);
  });

  it("un episodio `programado` también se puede vincular", async () => {
    const app = await montar();
    await dejarEn(app, 9, "tiktok", { estado: "programado" });
    const r = await vincular(app, { episodioId: app.idDe(9), red: "tiktok", idRemoto: "ext-tt" });
    expect(r.statusCode).toBe(200);
    expect((await app.guardado(9)).redes.tiktok.estado).toBe("publicado");
  });

  it("conserva la vinculación si la lectura de métricas falla", async () => {
    const app = await montar();
    await dejarEn(app, 9, "instagram", { estado: "publicado" });
    plataforma.cuando("zernio:metricas", "5xx");
    const r = await vincular(app, { episodioId: app.idDe(9), red: "instagram", idRemoto: "ext-1" });
    expect(r.statusCode).toBe(200);
    expect((await app.guardado(9)).redes.instagram.idRemoto).toBe("ext-1");
  });

  it("409 si la red ya está vinculada o el post pertenece a otro episodio", async () => {
    const app = await montar();
    await dejarEn(app, 9, "instagram", { estado: "publicado" });
    await dejarEn(app, 8, "instagram", { estado: "publicado" });
    expect(
      (await vincular(app, { episodioId: app.idDe(9), red: "instagram", idRemoto: "x" }))
        .statusCode,
    ).toBe(200);
    const otra = await vincular(app, { episodioId: app.idDe(9), red: "instagram", idRemoto: "y" });
    expect([otra.statusCode, codigoDe(otra)]).toEqual([409, "bloqueado"]);
    const duplicado = await vincular(app, {
      episodioId: app.idDe(8),
      red: "instagram",
      idRemoto: "x",
    });
    expect([duplicado.statusCode, codigoDe(duplicado)]).toEqual([409, "bloqueado"]);
    expect((await app.guardado(8)).redes.instagram.idRemoto).toBeNull();
  });

  it("409 si el episodio no está programado ni publicado", async () => {
    const app = await montar();
    const r = await vincular(app, { episodioId: app.idDe(9), red: "tiktok", idRemoto: "x" });
    expect([r.statusCode, codigoDe(r)]).toEqual([409, "bloqueado"]);
  });

  it("404 si el episodio no existe", async () => {
    const app = await montar();
    const r = await vincular(app, { episodioId: "ep99-nada", red: "tiktok", idRemoto: "x" });
    expect([r.statusCode, codigoDe(r)]).toEqual([404, "no_encontrado"]);
  });

  it("400 con cuerpo inválido", async () => {
    const app = await montar();
    await dejarEn(app, 9, "tiktok", { estado: "publicado" });
    const id = app.idDe(9);
    for (const cuerpo of [
      undefined,
      {},
      { episodioId: "mal id", red: "tiktok", idRemoto: "x" },
      { episodioId: id, red: "youtube", idRemoto: "x" },
      { episodioId: id, red: "tiktok", idRemoto: "   " },
      { episodioId: id, red: "tiktok", idRemoto: "x", extra: true },
      { episodioId: id, red: "tiktok", idRemoto: "x", url: "javascript:alert(1)" },
    ]) {
      const r = await vincular(app, cuerpo);
      expect([JSON.stringify(cuerpo), r.statusCode, codigoDe(r)]).toEqual([
        JSON.stringify(cuerpo),
        400,
        "datos_invalidos",
      ]);
    }
  });
});

describe("casos contra Zernio real (API falsa)", () => {
  it("lista con sugerencia por texto y fecha y reporta el error de una red sin tumbar la otra", async () => {
    const app = await montar();
    const cliente = crearClienteExternos({
      modo: "real",
      lector: crearLectorEntorno({ ZERNIO_API_KEY: CLAVE_ZERNIO }),
      destinos: plataforma.destinos,
    });
    await app.almacen.transaccion(async (tx) => {
      const episodio = await tx.episodios.obtener(app.idDe(9));
      if (!episodio) throw new Error("falta el episodio");
      const instagram = {
        ...episodio.redes.instagram,
        estado: "publicado" as const,
        texto: "Episodio de ejemplo publicado desde el teléfono",
      };
      await tx.episodios.actualizar(
        {
          ...episodio,
          fechaHora: "2030-01-19T15:00:00-06:00",
          redes: { ...episodio.redes, instagram },
        },
        episodio.version,
      );
    });
    const casos = (c: typeof cliente) =>
      crearCasosExternos({
        modo: "real",
        almacen: app.almacen,
        cliente: c,
        metricas: crearCasosMetricas({
          modo: "real",
          almacen: app.almacen,
          publicadores: crearPublicadores({
            modo: "real",
            lector: crearLectorEntorno({ ZERNIO_API_KEY: CLAVE_ZERNIO }),
            reloj,
            destinos: plataforma.destinos,
          }),
          reloj,
        }),
        reloj,
        entorno: { ZERNIO_API_KEY: CLAVE_ZERNIO },
      });
    plataforma.cuando("zernio:externos", {
      cuerpo: {
        data: [
          {
            id: "ext-1",
            platformPostId: "1",
            platformPostUrl: "https://www.instagram.com/reel/ABC123/",
            content: "Episodio de ejemplo publicado desde el teléfono",
            publishedAt: "2030-01-19T21:00:00.000Z",
          },
        ],
      },
    });
    const vista = await casos(cliente).listar();
    expect(vista.disponible).toBe(true);
    expect(vista.pendientes.find((p) => p.episodioId === app.idDe(9))?.sugerencia).toEqual({
      postId: "ext-1",
      motivo: "fecha_y_texto",
      confianza: "alta",
    });

    plataforma.cuando("zernio:externos", { estado: 403, cuerpo: {} });
    const falla = await casos(cliente).listar();
    expect(falla.errores.instagram).toMatch(/ZERNIO_API_KEY/);
    expect(JSON.stringify(falla)).not.toContain(CLAVE_ZERNIO);
  });
});
