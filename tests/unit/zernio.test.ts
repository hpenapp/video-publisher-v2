/** Adaptador de Zernio contra una API falsa en `127.0.0.1` (plan, paso 1). Sin internet. */
import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { REDES, type Red } from "../../src/compartido/redes.ts";
import {
  crearPublicadores,
  type OpcionesPublicadores,
} from "../../src/server/publicadores/indice.ts";
import { crearLectorEntorno } from "../../src/server/puertos/entorno.ts";
import { type ContextoPublicacion, ErrorPublicacion } from "../../src/server/puertos/publicador.ts";
import { ocultar } from "../../src/server/seguridad/ocultar.ts";
import { AHORA, crearEpisodio } from "../apoyo/fabricas.ts";
import {
  CLAVE_ZERNIO,
  crearPlataforma,
  FIRMA_SUBIDA,
  type Plataforma,
  SECRETOS,
} from "../apoyo/plataformas.ts";

const BYTES = randomBytes(200_000);
const episodio = crearEpisodio({ fechaHora: "2030-01-19T15:00:00-06:00" });
let carpeta = "";
let video = "";
let plataforma: Plataforma;

beforeAll(async () => {
  carpeta = await mkdtemp(path.join(os.tmpdir(), "vp-zernio-"));
  video = path.join(carpeta, "video.mp4");
  await writeFile(video, BYTES);
});
afterAll(() => rm(carpeta, { recursive: true, force: true }));
beforeEach(async () => {
  plataforma = await crearPlataforma();
});
afterEach(() => plataforma.cerrar());

const ENTORNO = { ZERNIO_API_KEY: CLAVE_ZERNIO } as Record<string, string>;

function publicadores(
  env: Record<string, string> = ENTORNO,
  extra: Partial<OpcionesPublicadores> = {},
) {
  return crearPublicadores({
    modo: "real",
    lector: crearLectorEntorno(env),
    reloj: { ahora: () => AHORA },
    destinos: plataforma.destinos,
    ...extra,
  });
}

function contexto(cambios: Partial<ContextoPublicacion> = {}) {
  const puntos: (string | undefined)[] = [];
  const ctx: ContextoPublicacion = {
    medio: {
      tamano: BYTES.length,
      abrir: (inicio, fin) =>
        createReadStream(video, {
          ...(inicio === undefined ? {} : { start: inicio }),
          ...(fin === undefined ? {} : { end: fin }),
        }),
    },
    progreso: () => {},
    async puntoSinRetorno(idRemoto) {
      puntos.push(idRemoto);
    },
    senal: new AbortController().signal,
    inmediato: false,
    ...cambios,
  };
  return { ctx, puntos };
}

async function fallo(promesa: Promise<unknown>): Promise<ErrorPublicacion> {
  const error = await promesa.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ErrorPublicacion);
  return error as ErrorPublicacion;
}

const json = (cuerpo: Buffer | undefined) => JSON.parse(String(cuerpo)) as Record<string, unknown>;

/** La dirección de la API no es secreta (sale en la simulación); la clave y la firma, sí. */
function sinFugas(texto: string, conOrigen = true) {
  for (const secreto of [CLAVE_ZERNIO, FIRMA_SUBIDA, ...(conOrigen ? [plataforma.origen] : [])]) {
    expect(texto).not.toContain(secreto);
  }
}

describe("elección del adaptador", () => {
  it("con ZERNIO_API_KEY, Instagram y TikTok programan y los demás no cambian", () => {
    const con = publicadores();
    expect(con.instagram.programa).toBe(true);
    expect(con.tiktok.programa).toBe(true);
    expect(con.youtube.programa).toBeUndefined();
    expect(con.instagram.faltantes()).toEqual([]);
  });

  it("sin la clave siguen los adaptadores directos", () => {
    const sin = publicadores(SECRETOS);
    expect(sin.instagram.programa).toBeUndefined();
    expect(sin.tiktok.programa).toBeUndefined();
    expect(sin.instagram.faltantes()).toEqual([]);
    const vacio = publicadores({});
    expect(vacio.instagram.faltantes()).toContain("META_IG_USER_ID");
  });

  it("sin clave y con Zernio solo simula: no pide variables de Meta", () => {
    expect(publicadores().instagram.simular(episodio, AHORA).programaEnPlataforma).toBe(true);
  });
});

describe.each(["instagram", "tiktok"] as const)("publicar en %s", (red) => {
  const clave = `${episodio.redes[red].idempotencyKey}:c1`;

  it("sube, crea el post programado y devuelve el id remoto", async () => {
    const { ctx, puntos } = contexto();
    const resultado = await publicadores()[red].publicar(episodio, ctx);
    expect(resultado).toMatchObject({ estado: "programado", idRemoto: "post-zernio-1", url: null });
    expect(plataforma.pasos()).toEqual([
      "zernio:cuentas",
      "zernio:preparar",
      "zernio:subida",
      "zernio:completar",
      "zernio:crear",
    ]);
    expect(puntos).toHaveLength(1);

    const subida = plataforma.de("zernio:subida")[0];
    expect(subida?.cuerpo.equals(BYTES)).toBe(true);
    expect(subida?.cabeceras.authorization).toBeUndefined();
    expect(subida?.cabeceras["content-type"]).toBe("video/mp4");

    const preparar = plataforma.de("zernio:preparar")[0];
    expect(json(preparar?.cuerpo)).toEqual({
      filename: `${episodio.id}.mp4`,
      contentType: "video/mp4",
      size: BYTES.length,
    });
    for (const paso of ["zernio:cuentas", "zernio:preparar", "zernio:completar", "zernio:crear"]) {
      expect(plataforma.de(paso)[0]?.cabeceras.authorization).toBe(`Bearer ${CLAVE_ZERNIO}`);
    }

    const crear = plataforma.de("zernio:crear")[0];
    expect(crear?.cabeceras["idempotency-key"]).toBe(clave);
    const cuerpo = json(crear?.cuerpo);
    expect(cuerpo).toMatchObject({
      scheduledFor: "2030-01-19T15:00:00",
      timezone: "America/Mexico_City",
      mediaItems: [{ type: "video", url: `${plataforma.origen}/medios/subida-1.mp4` }],
      platforms: [
        {
          platform: red,
          accountId: red === "instagram" ? "cuenta-ig" : "cuenta-tt",
          platformOptions:
            red === "instagram"
              ? { shareToFeed: true, isAiGenerated: true }
              : { commercialContentType: "none", videoMadeWithAi: true },
        },
      ],
    });
    expect(cuerpo).not.toHaveProperty("publishNow");
    expect(JSON.stringify(cuerpo)).not.toContain("privacyLevel");
    expect(JSON.stringify(cuerpo)).not.toContain("platformSpecificData");
  });

  it("«publicar ahora» manda publishNow y toma el id de Location si el cuerpo no lo trae", async () => {
    plataforma.cuando("zernio:crear", {
      estado: 202,
      cuerpo: {},
      cabeceras: { Location: "/v2/jobs/job_post_abc123" },
    });
    const { ctx } = contexto({ inmediato: true });
    const resultado = await publicadores()[red].publicar(episodio, ctx);
    expect(resultado.idRemoto).toBe("abc123");
    const cuerpo = json(plataforma.de("zernio:crear")[0]?.cuerpo);
    expect(cuerpo.publishNow).toBe(true);
    expect(cuerpo).not.toHaveProperty("scheduledFor");
  });

  it("sin cuenta conectada es un fallo seguro que nombra la red y no sube nada", async () => {
    plataforma.cuando("zernio:cuentas", { cuerpo: { data: [] } });
    const { ctx, puntos } = contexto();
    const error = await fallo(publicadores()[red].publicar(episodio, ctx));
    expect(error.tipo).toBe("seguro");
    expect(error.message).toMatch(/Falta conectar/);
    expect(plataforma.pasos()).toEqual(["zernio:cuentas"]);
    expect(puntos).toEqual([]);
  });

  it("una cuenta que pide reconexión es un fallo seguro", async () => {
    plataforma.cuando("zernio:cuentas", {
      cuerpo: { data: [{ id: "x", platform: red, status: "error", needsReconnection: true }] },
    });
    const error = await fallo(publicadores()[red].publicar(episodio, contexto().ctx));
    expect(error.tipo).toBe("seguro");
    expect(error.message).toMatch(/reconectarse/);
  });

  it("un video demasiado pequeño (too_small) falla sin llegar a crear el post", async () => {
    plataforma.cuando("zernio:completar", {
      estado: 422,
      cuerpo: { code: "too_small", type: "validation", message: "El archivo es muy pequeño" },
    });
    const { ctx, puntos } = contexto();
    const error = await fallo(publicadores()[red].publicar(episodio, ctx));
    expect(error.tipo).toBe("seguro");
    expect(error.message).toMatch(/demasiado pequeño/);
    expect(plataforma.pasos()).not.toContain("zernio:crear");
    expect(puntos).toEqual([]);
  });

  it("402 de facturación es un fallo definitivo que habla del plan", async () => {
    plataforma.cuando("zernio:crear", {
      estado: 402,
      cuerpo: { code: "free_tier_exceeded", type: "billing", message: "Límite del plan" },
    });
    const error = await fallo(publicadores()[red].publicar(episodio, contexto().ctx));
    expect(error.tipo).toBe("seguro");
    expect(error.message).toMatch(/plan o la facturación/);
    sinFugas(error.message);
  });

  it("un 4xx de validación al crear es fallo; no se reintenta a ciegas", async () => {
    plataforma.cuando("zernio:crear", { estado: 400, cuerpo: { code: "invalid", message: "mal" } });
    const error = await fallo(publicadores()[red].publicar(episodio, contexto().ctx));
    expect(error.tipo).toBe("seguro");
    expect(plataforma.de("zernio:crear")).toHaveLength(1);
  });

  it.each([
    ["5xx", "5xx" as const],
    ["corte de conexión", "cortar" as const],
  ])("%s tras enviar POST /posts queda incierto, con el punto sin retorno", async (_n, accion) => {
    plataforma.cuando("zernio:crear", accion);
    const { ctx, puntos } = contexto();
    const error = await fallo(publicadores()[red].publicar(episodio, ctx));
    expect(error.tipo).toBe("incierto");
    expect(puntos).toHaveLength(1);
    expect(plataforma.de("zernio:crear")).toHaveLength(1);
    sinFugas(error.message);
  });

  it("el tiempo agotado tras POST /posts queda incierto", async () => {
    plataforma.cuando("zernio:crear", "colgar");
    const publicador = publicadores(ENTORNO, {
      tiempos: { inactividadMs: 100, respuestaMs: 100 },
    })[red];
    const error = await fallo(publicador.publicar(episodio, contexto().ctx));
    expect(error.tipo).toBe("incierto");
  });

  it("falla antes del punto en la subida: seguro y sin crear el post", async () => {
    plataforma.cuando("zernio:subida", "5xx");
    const { ctx, puntos } = contexto();
    const error = await fallo(publicadores()[red].publicar(episodio, ctx));
    expect(error.tipo).toBe("seguro");
    expect(puntos).toEqual([]);
    sinFugas(error.message);
  });

  it("repetir usa la misma Idempotency-Key en el POST /posts", async () => {
    const primera = await publicadores()[red].publicar(episodio, contexto().ctx);
    const segunda = await publicadores()[red].publicar(episodio, contexto().ctx);
    expect(segunda.idRemoto).toBe(primera.idRemoto);
    const claves = plataforma.de("zernio:crear").map((p) => p.cabeceras["idempotency-key"]);
    expect(claves).toEqual([clave, clave]);
    const claves2 = plataforma.de("zernio:preparar").map((p) => p.cabeceras["idempotency-key"]);
    expect(claves2).toEqual([`${clave}:archivo`, `${clave}:archivo`]);
  });

  it("tras restablecer (otro ciclo) las claves cambian; el reintento del mismo ciclo las repite", async () => {
    const ciclo2 = {
      ...episodio,
      redes: { ...episodio.redes, [red]: { ...episodio.redes[red], ciclo: 2 } },
    };
    await publicadores()[red].publicar(episodio, contexto().ctx);
    await publicadores()[red].publicar(episodio, contexto().ctx);
    await publicadores()[red].publicar(ciclo2, contexto().ctx);
    const claves = (paso: string) => plataforma.de(paso).map((p) => p.cabeceras["idempotency-key"]);
    for (const paso of ["zernio:crear", "zernio:preparar", "zernio:completar"]) {
      const [a, b, c] = claves(paso);
      expect(a).toBe(b);
      expect(c).not.toBe(a);
      expect(c).toContain(":c2");
    }
  });

  it("sin la clave no hace ninguna petición", async () => {
    const sinClave = publicadores({}, {});
    // Sin ZERNIO_API_KEY se usa el adaptador directo, que también exige sus variables.
    expect(sinClave[red].programa).toBeUndefined();
    expect(sinClave[red].faltantes().length).toBeGreaterThan(0);
    expect(plataforma.peticiones).toEqual([]);
  });

  it("la clave no aparece en errores, simulación ni comprobación", async () => {
    plataforma.cuando("zernio:crear", "4xx");
    const todos = publicadores();
    const error = await fallo(todos[red].publicar(episodio, contexto().ctx));
    sinFugas(error.message);
    sinFugas(JSON.stringify(todos[red].simular(episodio, AHORA)), false);
    const comprobacion = await todos[red].comprobar();
    sinFugas(JSON.stringify(comprobacion), false);
    expect(ocultar(`Authorization: Bearer ${CLAVE_ZERNIO} ${CLAVE_ZERNIO}`, ENTORNO)).not.toContain(
      CLAVE_ZERNIO,
    );
  });
});

describe("consultar, cancelar y comprobar", () => {
  it.each([
    ["published", "publicado"],
    ["failed", "error"],
    ["cancelled", "error"],
    ["pending", "pendiente"],
    ["processing", "pendiente"],
    ["uploading", "pendiente"],
  ] as const)("el estado %s de Zernio es «%s»", async (remoto, esperado) => {
    plataforma.cuando("zernio:estado", {
      cuerpo: {
        id: "p1",
        status: remoto,
        platforms: [
          {
            platform: "instagram",
            status: remoto,
            platformPostUrl: "https://instagram.com/reel/x/",
          },
        ],
      },
    });
    const estado = await publicadores().instagram.consultar?.("p1");
    expect(estado?.estado).toBe(esperado);
    if (esperado === "publicado") {
      expect(estado).toEqual({ estado: "publicado", url: "https://instagram.com/reel/x/" });
    }
    expect(plataforma.de("zernio:estado")[0]?.ruta).toBe("/v2/posts/p1");
  });

  it("un enlace que no es http(s) se descarta", async () => {
    plataforma.cuando("zernio:estado", {
      cuerpo: {
        status: "published",
        platforms: [
          { platform: "tiktok", status: "published", platformPostUrl: "javascript:alert(1)" },
        ],
      },
    });
    expect(await publicadores().tiktok.consultar?.("p1")).toEqual({
      estado: "publicado",
      url: null,
    });
  });

  it("un error de red al consultar lanza (se reintentará) y no filtra la clave", async () => {
    plataforma.cuando("zernio:estado", "5xx");
    const error = await publicadores()
      .instagram.consultar?.("p1")
      .then(
        () => null,
        (e: Error) => e,
      );
    expect(error).toBeInstanceOf(Error);
    sinFugas((error as Error).message);
  });

  it("un 404 al consultar es un error definitivo", async () => {
    plataforma.cuando("zernio:estado", { estado: 404, cuerpo: {} });
    expect((await publicadores().instagram.consultar?.("p1"))?.estado).toBe("error");
  });

  it("cancelar hace DELETE con Idempotency-Key y tolera un 404", async () => {
    await publicadores().instagram.cancelar?.("p1");
    const borrar = plataforma.de("zernio:borrar")[0];
    expect(borrar?.metodo).toBe("DELETE");
    expect(borrar?.ruta).toBe("/v2/posts/p1");
    expect(borrar?.cabeceras["idempotency-key"]).toBeTruthy();
    plataforma.cuando("zernio:borrar", { estado: 404, cuerpo: {} });
    await publicadores().instagram.cancelar?.("p1");
    plataforma.cuando("zernio:borrar", "5xx");
    await expect(publicadores().instagram.cancelar?.("p1")).rejects.toThrow(/503/);
  });

  it("comprobar dice qué cuentas hay y cuál falta", async () => {
    const todos = publicadores();
    expect(await todos.instagram.comprobar()).toEqual({
      ok: true,
      mensaje: "Zernio: Instagram conectada (@ig_falso).",
    });
    plataforma.cuando("zernio:cuentas", {
      cuerpo: { data: [{ id: "c", platform: "instagram", username: "u" }] },
    });
    const tiktok = await publicadores().tiktok.comprobar();
    expect(tiktok?.ok).toBe(false);
    expect(tiktok?.mensaje).toMatch(/Falta conectar TikTok/);
  });

  it("YouTube y Facebook no usan Zernio; solo YouTube consulta, y solo lo vencido", () => {
    for (const red of REDES.filter((r: Red) => r === "youtube" || r === "facebook")) {
      expect(publicadores()[red].programa).toBeUndefined();
      expect(publicadores()[red].cancelar).toBeUndefined();
    }
    expect(publicadores().facebook.consultar).toBeUndefined();
    expect(publicadores().youtube.consultar).toBeDefined();
    expect(publicadores().youtube.sondearSoloVencidos).toBe(true);
  });
});

describe("simulación y modos sin red", () => {
  it("programa en plataforma y exige fecha futura también en Instagram", () => {
    const pasado = crearEpisodio({ fechaHora: "2030-01-10T10:00:00-06:00" });
    const simulacion = publicadores().instagram.simular(pasado, AHORA);
    expect(simulacion.programaEnPlataforma).toBe(true);
    expect(simulacion.listo).toBe(false);
    expect(JSON.stringify(simulacion.payload)).toContain("scheduledFor");
    expect(publicadores().instagram.simular(episodio, AHORA).listo).toBe(true);
  });

  it("simulador y desactivada no tocan la red aunque haya clave", async () => {
    for (const modo of ["simulador", "desactivada"] as const) {
      const todos = publicadores(ENTORNO, { modo, pausaSimuladorMs: 1 });
      for (const red of ["instagram", "tiktok"] as const) {
        const { ctx } = contexto();
        if (modo === "simulador") {
          const resultado = await todos[red].publicar(episodio, ctx);
          expect(resultado.estado).toBe("programado");
        } else {
          await fallo(todos[red].publicar(episodio, ctx));
        }
      }
      expect(plataforma.peticiones).toEqual([]);
    }
  });
});
