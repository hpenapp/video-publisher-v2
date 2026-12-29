/** Métricas: migración, historial sin duplicados, recolector (sin permiso, espaciado) y adaptadores. */
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { type Metricas, metricasVacias } from "../../src/compartido/metricas.ts";
import { REDES, type Red } from "../../src/compartido/redes.ts";
import type { Episodio } from "../../src/compartido/tipos.ts";
import { MIGRACIONES } from "../../src/server/almacen/migraciones.ts";
import { abrirAlmacenSqlite, EN_MEMORIA } from "../../src/server/almacen/sqlite.ts";
import { crearRecolectorMetricas } from "../../src/server/casos/metricas.ts";
import { crearPublicadores } from "../../src/server/publicadores/indice.ts";
import type { Almacen } from "../../src/server/puertos/almacen.ts";
import { crearLectorEntorno } from "../../src/server/puertos/entorno.ts";
import type {
  Publicador,
  Publicadores,
  ResultadoMetricas,
} from "../../src/server/puertos/publicador.ts";
import { AHORA, crearEpisodio, fechaRelativa } from "../apoyo/fabricas.ts";
import {
  CLAVE_ZERNIO,
  crearPlataforma,
  type Plataforma,
  SECRETOS,
  TOKEN_YOUTUBE,
} from "../apoyo/plataformas.ts";

const HORA = 3_600_000;
const metricas = (cambios: Partial<Metricas> = {}): Metricas => ({
  ...metricasVacias(),
  ...cambios,
});

const abiertos: Almacen[] = [];
const carpetas: string[] = [];
afterEach(async () => {
  for (const almacen of abiertos.splice(0)) await almacen.cerrar();
  for (const carpeta of carpetas.splice(0)) await rm(carpeta, { recursive: true, force: true });
});

function almacenNuevo(): Almacen {
  const almacen = abrirAlmacenSqlite({ ruta: EN_MEMORIA });
  abiertos.push(almacen);
  return almacen;
}

const insertar = (almacen: Almacen, ...episodios: Episodio[]) =>
  almacen.transaccion(async (tx) => {
    for (const episodio of episodios) await tx.episodios.insertar(episodio);
  });

describe("migración 2: tablas de métricas", () => {
  it("una base de la versión 1 con datos las recibe sin perder nada", async () => {
    const carpeta = await mkdtemp(path.join(os.tmpdir(), "vp-metricas-"));
    carpetas.push(carpeta);
    const ruta = path.join(carpeta, "base.sqlite");
    const antes = abrirAlmacenSqlite({ ruta, migraciones: MIGRACIONES.slice(0, 1) });
    await insertar(antes, crearEpisodio());
    await antes.cerrar();

    const despues = abrirAlmacenSqlite({ ruta });
    abiertos.push(despues);
    const { episodios, historial, estados } = await despues.leer(async (tx) => ({
      episodios: await tx.episodios.listar(),
      historial: await tx.metricas.historial(),
      estados: await tx.metricas.estados(),
    }));
    expect(episodios).toEqual([crearEpisodio()]);
    expect(historial).toEqual([]);
    expect(estados).toEqual([]);
    expect(MIGRACIONES.at(-1)?.version).toBe(5);
  });
});

describe("historial de métricas", () => {
  it("guarda una fila por lectura y no duplica si nada cambió", async () => {
    const almacen = almacenNuevo();
    const episodio = crearEpisodio();
    await insertar(almacen, episodio);
    const guardar = (leidoEn: string, m: Metricas) =>
      almacen.transaccion((tx) =>
        tx.metricas.guardar({ episodioId: episodio.id, red: "instagram", leidoEn, metricas: m }),
      );

    expect(await guardar("2030-01-10T10:00:00Z", metricas({ vistas: 10, meGusta: 2 }))).toBe(true);
    expect(await guardar("2030-01-10T11:00:00Z", metricas({ vistas: 10, meGusta: 2 }))).toBe(false);
    expect(await guardar("2030-01-10T12:00:00Z", metricas({ vistas: 12, meGusta: 2 }))).toBe(true);
    // Otra red del mismo episodio no se compara con la de Instagram.
    await almacen.transaccion((tx) =>
      tx.metricas.guardar({
        episodioId: episodio.id,
        red: "tiktok",
        leidoEn: "2030-01-10T12:00:00Z",
        metricas: metricas({ vistas: 12, meGusta: 2 }),
      }),
    );

    const todo = await almacen.leer((tx) => tx.metricas.historial());
    expect(todo.map((l) => [l.red, l.leidoEn, l.metricas.vistas])).toEqual([
      ["instagram", "2030-01-10T10:00:00Z", 10],
      ["instagram", "2030-01-10T12:00:00Z", 12],
      ["tiktok", "2030-01-10T12:00:00Z", 12],
    ]);
    // Lo que la red no da queda en null, no en 0.
    expect(todo[0]?.metricas.alcance).toBeNull();
    const solo = await almacen.leer((tx) => tx.metricas.historial({ red: "tiktok" }));
    expect(solo).toHaveLength(1);
  });
});

/** Publicadores falsos: solo `metricas` hace algo. */
function espia(respuestas: Partial<Record<Red, () => Promise<ResultadoMetricas>>>) {
  const llamadas: { red: Red; id: string }[] = [];
  const publicadores = Object.fromEntries(
    REDES.map((red) => {
      const responder = respuestas[red];
      const publicador: Partial<Publicador> = {
        red,
        faltantes: () => [],
        ...(responder
          ? {
              metricas: async (id: string) => {
                llamadas.push({ red, id });
                return responder();
              },
            }
          : {}),
      };
      return [red, publicador];
    }),
  ) as unknown as Publicadores;
  return { publicadores, llamadas };
}

function montarRecolector(
  respuestas: Parameters<typeof espia>[0],
  opciones: { modo?: "real" | "simulador" | "desactivada"; maximoPorMinuto?: number } = {},
) {
  const almacen = almacenNuevo();
  const { publicadores, llamadas } = espia(respuestas);
  let desplazamiento = 0;
  const avisos: string[] = [];
  const recolector = crearRecolectorMetricas({
    modo: opciones.modo ?? "real",
    almacen,
    publicadores,
    reloj: { ahora: () => new Date(AHORA.getTime() + desplazamiento) },
    entorno: {},
    avisar: (mensaje) => avisos.push(mensaje),
    ...(opciones.maximoPorMinuto === undefined
      ? {}
      : { maximoPorMinuto: opciones.maximoPorMinuto }),
  });
  return {
    almacen,
    recolector,
    llamadas,
    avisos,
    avanzar: (ms: number) => {
      desplazamiento += ms;
    },
  };
}

const publicadoEn = (numero: number, red: Red, fechaHora = fechaRelativa(-1)) =>
  crearEpisodio({
    numero,
    fechaHora,
    redes: { [red]: { estado: "publicado", idRemoto: `remoto-${numero}` } },
  });

describe("recolector de métricas", () => {
  it("lee solo lo `publicado`, guarda el historial y no repite hasta que toque", async () => {
    const montaje = montarRecolector({
      instagram: async () => ({ estado: "ok", metricas: metricas({ vistas: 5 }) }),
    });
    const programado = crearEpisodio({
      numero: 2,
      redes: { instagram: { estado: "programado", idRemoto: "x" } },
    });
    await insertar(montaje.almacen, publicadoEn(1, "instagram"), programado);

    expect(await montaje.recolector.recolectar()).toBe(1);
    expect(montaje.llamadas).toEqual([{ red: "instagram", id: "remoto-1" }]);

    // Un barrido posterior, pero antes de la hora de espaciado: nada.
    montaje.avanzar(2 * 60_000);
    expect(await montaje.recolector.recolectar()).toBe(0);
    // Un día de antigüedad (se publicó hace ~1 día y 3 h): toca cada 6 h.
    montaje.avanzar(7 * HORA);
    expect(await montaje.recolector.recolectar()).toBe(1);

    const historial = await montaje.almacen.leer((tx) => tx.metricas.historial());
    // Mismas cifras: la segunda lectura no añade fila.
    expect(historial).toHaveLength(1);
    const [estado] = await montaje.almacen.leer((tx) => tx.metricas.estados());
    expect(estado).toMatchObject({ red: "instagram", estado: "ok" });
  });

  it("«sin permiso» queda anotado y no se reintenta en cada barrido", async () => {
    const montaje = montarRecolector({
      youtube: async () => ({ estado: "sin_permiso", mensaje: "YouTube no dejó leer." }),
    });
    await insertar(montaje.almacen, publicadoEn(1, "youtube"));

    expect(await montaje.recolector.recolectar()).toBe(1);
    for (const horas of [1, 2, 6, 12]) {
      montaje.avanzar(horas * HORA);
      expect(await montaje.recolector.recolectar()).toBe(0);
    }
    expect(montaje.llamadas).toHaveLength(1);
    const [estado] = await montaje.almacen.leer((tx) => tx.metricas.estados());
    expect(estado).toMatchObject({ estado: "sin_permiso", mensaje: "YouTube no dejó leer." });
    expect(await montaje.almacen.leer((tx) => tx.metricas.historial())).toEqual([]);
    expect(montaje.avisos).toEqual([]);

    // Pasado el día, vuelve a probar una vez.
    montaje.avanzar(13 * HORA);
    expect(await montaje.recolector.recolectar()).toBe(1);
  });

  it("un fallo pasajero se anota y se reintenta según el espaciado, no cada minuto", async () => {
    let falla = true;
    const montaje = montarRecolector({
      facebook: async () => {
        if (falla) throw new Error("Facebook respondió 503.");
        return { estado: "ok", metricas: metricas({ vistas: 1 }) };
      },
    });
    await insertar(montaje.almacen, publicadoEn(1, "facebook"));
    expect(await montaje.recolector.recolectar()).toBe(1);
    expect(montaje.avisos[0]).toContain("Facebook respondió 503");
    montaje.avanzar(2 * 60_000);
    expect(await montaje.recolector.recolectar()).toBe(0);
    falla = false;
    montaje.avanzar(7 * HORA);
    expect(await montaje.recolector.recolectar()).toBe(1);
    expect((await montaje.almacen.leer((tx) => tx.metricas.estados()))[0]?.estado).toBe("ok");
  });

  it("«pendiente» no guarda lecturas; en modo desactivada no lee nada", async () => {
    const pendiente = montarRecolector({ instagram: async () => ({ estado: "pendiente" }) });
    await insertar(pendiente.almacen, publicadoEn(1, "instagram"));
    expect(await pendiente.recolector.recolectar()).toBe(1);
    expect(await pendiente.almacen.leer((tx) => tx.metricas.historial())).toEqual([]);
    expect((await pendiente.almacen.leer((tx) => tx.metricas.estados()))[0]?.estado).toBe(
      "pendiente",
    );

    const apagado = montarRecolector(
      { instagram: async () => ({ estado: "ok", metricas: metricas({ vistas: 1 }) }) },
      { modo: "desactivada" },
    );
    await insertar(apagado.almacen, publicadoEn(1, "instagram"));
    expect(await apagado.recolector.recolectar()).toBe(0);
    expect(apagado.llamadas).toEqual([]);
  });

  it("respeta el límite por minuto y la señal de apagado", async () => {
    const respuesta = async (): Promise<ResultadoMetricas> => ({
      estado: "ok",
      metricas: metricas({ vistas: 1 }),
    });
    const limitado = montarRecolector({ instagram: respuesta }, { maximoPorMinuto: 2 });
    await insertar(limitado.almacen, ...[1, 2, 3, 4].map((n) => publicadoEn(n, "instagram")));
    expect(await limitado.recolector.recolectar()).toBe(2);
    // Un minuto después se retoma con los que faltan.
    limitado.avanzar(61_000);
    expect(await limitado.recolector.recolectar()).toBe(2);
    expect(limitado.llamadas.map((l) => l.id).sort()).toEqual([
      "remoto-1",
      "remoto-2",
      "remoto-3",
      "remoto-4",
    ]);

    const apagando = montarRecolector({ instagram: respuesta });
    await insertar(apagando.almacen, publicadoEn(1, "instagram"));
    const control = new AbortController();
    control.abort();
    expect(await apagando.recolector.recolectar(control.signal)).toBe(0);
  });
});

describe("adaptadores de métricas con API falsa", () => {
  let plataforma: Plataforma;
  afterEach(() => plataforma?.cerrar());

  async function publicadores(env: Record<string, string>) {
    plataforma = await crearPlataforma();
    return crearPublicadores({
      modo: "real",
      lector: crearLectorEntorno(env),
      reloj: { ahora: () => AHORA },
      destinos: plataforma.destinos,
    });
  }

  it("Zernio: mapea las métricas del post y nunca manda la clave fuera de Authorization", async () => {
    const reales = await publicadores({ ZERNIO_API_KEY: CLAVE_ZERNIO });
    const resultado = await reales.instagram.metricas?.("post-1");
    expect(resultado).toEqual({
      estado: "ok",
      metricas: {
        vistas: 1200,
        alcance: 900,
        impresiones: 1500,
        meGusta: 80,
        comentarios: 6,
        compartidos: 9,
        guardados: 12,
      },
    });
    const [peticion] = plataforma.de("zernio:metricas");
    expect(peticion?.metodo).toBe("GET");
    expect(peticion?.ruta).toContain("postId=post-1");
    expect(peticion?.cabeceras.authorization).toBe(`Bearer ${CLAVE_ZERNIO}`);
    expect(peticion?.ruta).not.toContain(CLAVE_ZERNIO);
  });

  it("Zernio: sin datos aún es «pendiente»; 402/401 es «sin permiso»; 503 es un error pasajero", async () => {
    const reales = await publicadores({ ZERNIO_API_KEY: CLAVE_ZERNIO });
    plataforma.cuando("zernio:metricas", { cuerpo: { data: [], meta: { missingIds: ["x"] } } });
    expect(await reales.tiktok.metricas?.("x")).toEqual({ estado: "pendiente" });

    plataforma.cuando("zernio:metricas", {
      estado: 402,
      cuerpo: { error: { code: "analytics_addon_required" } },
    });
    const sinPlan = await reales.tiktok.metricas?.("x");
    expect(sinPlan).toMatchObject({ estado: "sin_permiso" });
    expect(JSON.stringify(sinPlan)).toContain("analytics_addon_required");

    plataforma.cuando("zernio:metricas", "401");
    expect(await reales.instagram.metricas?.("x")).toMatchObject({ estado: "sin_permiso" });

    plataforma.cuando("zernio:metricas", "5xx");
    await expect(reales.instagram.metricas?.("x")).rejects.toThrow(/503/);
    // Ni el error ni nada repite la clave.
    plataforma.cuando("zernio:metricas", "5xx");
    await reales.instagram.metricas?.("x").catch((error: Error) => {
      expect(error.message).not.toContain(CLAVE_ZERNIO);
    });
  });

  it("Zernio: mejores horas con la forma de la v2 (lunes = 1) y la antigua (lunes = 0)", async () => {
    const reales = await publicadores({ ZERNIO_API_KEY: CLAVE_ZERNIO });
    expect(await reales.instagram.mejoresHoras?.()).toEqual([
      { dia: 1, hora: 1, promedio: 30, publicaciones: 3 },
      { dia: 0, hora: 14, promedio: 5, publicaciones: 2 },
    ]);
    plataforma.cuando("zernio:mejores-horas", {
      cuerpo: { data: [{ day_of_week: 4, hour: 3, avg_engagement: 7.5, post_count: 2 }] },
    });
    expect(await reales.instagram.mejoresHoras?.()).toEqual([
      { dia: 4, hora: 3, promedio: 7.5, publicaciones: 2 },
    ]);
  });

  it("YouTube: estadísticas públicas del video; 403 es «sin permiso»", async () => {
    const reales = await publicadores(SECRETOS);
    expect(await reales.youtube.metricas?.("yt-123")).toEqual({
      estado: "ok",
      metricas: metricas({ vistas: 1500, meGusta: 90, comentarios: 7 }),
    });
    const [peticion] = plataforma.de("youtube:estadisticas");
    expect(peticion?.ruta).toContain("part=statistics");
    expect(peticion?.ruta).toContain("id=yt-123");
    expect(peticion?.cabeceras.authorization).toBe(`Bearer ${TOKEN_YOUTUBE}`);

    plataforma.cuando("youtube:estadisticas", { estado: 403, cuerpo: { error: { code: 403 } } });
    const rechazado = await reales.youtube.metricas?.("yt-123");
    expect(rechazado).toMatchObject({ estado: "sin_permiso" });
    expect(JSON.stringify(rechazado)).not.toContain(TOKEN_YOUTUBE);
  });

  it("Facebook: vistas, me gusta y comentarios; el error de permisos de Graph es «sin permiso»", async () => {
    const reales = await publicadores(SECRETOS);
    expect(await reales.facebook.metricas?.("fb-video-1")).toEqual({
      estado: "ok",
      metricas: metricas({ vistas: 800, meGusta: 33, comentarios: 4 }),
    });
    plataforma.cuando("facebook:metricas", {
      estado: 400,
      cuerpo: { error: { code: 200, message: "(#200) permisos" } },
    });
    expect(await reales.facebook.metricas?.("fb-video-1")).toMatchObject({ estado: "sin_permiso" });
    plataforma.cuando("facebook:metricas", "5xx");
    await expect(reales.facebook.metricas?.("fb-video-1")).rejects.toThrow(/503/);
  });
});
