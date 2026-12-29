/** Cada adaptador contra las plataformas falsas de `127.0.0.1` (plan F4). */
import { randomBytes } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { REDES, type Red } from "../../src/compartido/redes.ts";
import {
  crearClienteHttp,
  DESTINOS,
  MAXIMO_RESPUESTA,
} from "../../src/server/publicadores/http.ts";
import {
  crearPublicadores,
  type OpcionesPublicadores,
} from "../../src/server/publicadores/indice.ts";
import { origenTiktok, TROCEO } from "../../src/server/publicadores/tiktok.ts";
import { crearLectorEntorno } from "../../src/server/puertos/entorno.ts";
import { type ContextoPublicacion, ErrorPublicacion } from "../../src/server/puertos/publicador.ts";
import { AHORA, crearEpisodio } from "../apoyo/fabricas.ts";
import {
  type Accion,
  crearPlataforma,
  FIRMA_SUBIDA,
  type Plataforma,
  SECRETOS,
  TOKEN_TIKTOK,
  TOKEN_YOUTUBE,
} from "../apoyo/plataformas.ts";

const BYTES = randomBytes(300_000);
const episodio = crearEpisodio({ fechaHora: "2030-01-19T15:00:00-06:00" });
let carpeta = "";
let video = "";
let plataforma: Plataforma;
let ajena: Plataforma;

beforeAll(async () => {
  carpeta = await mkdtemp(path.join(os.tmpdir(), "vp-publicadores-"));
  video = path.join(carpeta, "video.mp4");
  await writeFile(video, BYTES);
});
afterAll(() => rm(carpeta, { recursive: true, force: true }));
beforeEach(async () => {
  plataforma = await crearPlataforma();
  ajena = await crearPlataforma();
});
afterEach(async () => {
  await plataforma.cerrar();
  await ajena.cerrar();
});

function publicadores(extra: Partial<OpcionesPublicadores> = {}, env = SECRETOS as object) {
  return crearPublicadores({
    modo: "real",
    lector: crearLectorEntorno(env as Record<string, string>),
    reloj: { ahora: () => AHORA },
    destinos: plataforma.destinos,
    sondeo: { intentos: 3, pausaMs: 1 },
    ...extra,
  });
}

function contexto(cambios: Partial<ContextoPublicacion> = {}) {
  const puntos: { idRemoto: string | undefined; antes: string[] }[] = [];
  const progresos: [number, number][] = [];
  const ctx: ContextoPublicacion = {
    medio: {
      tamano: BYTES.length,
      abrir: (inicio, fin) =>
        createReadStream(video, {
          ...(inicio === undefined ? {} : { start: inicio }),
          ...(fin === undefined ? {} : { end: fin }),
        }),
    },
    progreso: (enviados, total) => progresos.push([enviados, total]),
    async puntoSinRetorno(idRemoto) {
      puntos.push({ idRemoto, antes: plataforma.pasos() });
      // Persistir tarda: mientras tanto no puede salir ninguna petición.
      await esperar(30);
      expect(plataforma.pasos()).toEqual(puntos.at(-1)?.antes);
    },
    senal: new AbortController().signal,
    inmediato: true,
    ...cambios,
  };
  return { ctx, puntos, progresos };
}

async function fallo(promesa: Promise<unknown>): Promise<ErrorPublicacion> {
  const error = await promesa.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ErrorPublicacion);
  return error as ErrorPublicacion;
}

const formulario = (cuerpo: Buffer | undefined) =>
  Object.fromEntries(new URLSearchParams(String(cuerpo)));

function sinFugas(mensaje: string) {
  for (const secreto of [
    ...Object.values(SECRETOS).filter((s) => /secreto|token|refresco/.test(s)),
    TOKEN_YOUTUBE,
    TOKEN_TIKTOK,
    FIRMA_SUBIDA,
    plataforma.origen,
  ]) {
    expect(mensaje).not.toContain(secreto);
  }
}

/** Cada petición con cuerpo declara su tamaño exacto y nunca usa `chunked`. */
function conLongitudExacta() {
  for (const peticion of plataforma.peticiones) {
    expect(peticion.cabeceras["transfer-encoding"]).toBeUndefined();
    if (peticion.metodo !== "GET") {
      expect(peticion.cabeceras["content-length"]).toBe(String(peticion.cuerpo.length));
    }
  }
}

describe("YouTube", () => {
  it("hace las tres peticiones exactas y sube los bytes íntegros", async () => {
    const { ctx, puntos, progresos } = contexto();
    const resultado = await publicadores().youtube.publicar(episodio, ctx);

    expect(resultado).toEqual({
      estado: "programado",
      idRemoto: "yt-123",
      url: "https://www.youtube.com/shorts/yt-123",
      nota: "Programado. Revisa en Studio la audiencia, la etiqueta de IA y la portada.",
    });
    const [token, inicio, subida] = plataforma.peticiones;
    expect([token?.metodo, token?.ruta]).toEqual(["POST", "/token"]);
    expect(token?.cabeceras["content-type"]).toBe("application/x-www-form-urlencoded");
    expect(formulario(token?.cuerpo)).toEqual({
      client_id: SECRETOS.YOUTUBE_CLIENT_ID,
      client_secret: SECRETOS.YOUTUBE_CLIENT_SECRET,
      refresh_token: SECRETOS.YOUTUBE_REFRESH_TOKEN,
      grant_type: "refresh_token",
    });
    expect([inicio?.metodo, inicio?.ruta]).toEqual([
      "POST",
      "/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    ]);
    expect(inicio?.cabeceras).toMatchObject({
      authorization: `Bearer ${TOKEN_YOUTUBE}`,
      "x-upload-content-length": String(BYTES.length),
      "x-upload-content-type": "video/mp4",
    });
    expect(JSON.parse(String(inicio?.cuerpo))).toEqual({
      snippet: {
        title: "Un título de prueba",
        description: "Los leones duermen mucho.\n\n#leones #niños",
        tags: ["leones", "niños"],
        categoryId: "1",
        defaultLanguage: "es-MX",
        defaultAudioLanguage: "es-MX",
      },
      status: {
        privacyStatus: "private",
        publishAt: "2030-01-19T15:00:00-06:00",
        selfDeclaredMadeForKids: true,
        containsSyntheticMedia: true,
      },
    });
    expect([subida?.metodo, subida?.ruta]).toEqual([
      "PUT",
      `/subida/youtube?upload_id=${FIRMA_SUBIDA}`,
    ]);
    expect(subida?.cabeceras.authorization).toBe(`Bearer ${TOKEN_YOUTUBE}`);
    expect(subida?.cabeceras["content-type"]).toBe("video/mp4");
    expect(subida?.cuerpo.equals(BYTES)).toBe(true);
    conLongitudExacta();
    expect(puntos).toEqual([{ idRemoto: undefined, antes: ["youtube:token", "youtube:inicio"] }]);
    expect(progresos.at(-1)).toEqual([BYTES.length, BYTES.length]);
    expect(progresos.length).toBeGreaterThan(1);
  });

  it("avisa si YouTube no confirma la fecha", async () => {
    plataforma.cuando("youtube:subida", { cuerpo: { id: "yt-9", status: {} } });
    const resultado = await publicadores().youtube.publicar(episodio, contexto().ctx);
    expect(resultado.nota).toBe("Subido, pero YouTube no confirmó la fecha: revisa en Studio");
  });

  it("sin id en la respuesta queda incierto", async () => {
    plataforma.cuando("youtube:subida", { cuerpo: {} });
    const error = await fallo(publicadores().youtube.publicar(episodio, contexto().ctx));
    expect(error.tipo).toBe("incierto");
  });
});

describe("YouTube: consultar el estado", () => {
  const estado = (status: object) => ({ cuerpo: { items: [{ id: "yt-123", status }] } });

  it("pide part=status con el token y pasa a publicado con enlace de shorts", async () => {
    const resultado = await publicadores().youtube.consultar?.("yt-123");
    expect(resultado).toEqual({
      estado: "publicado",
      url: "https://www.youtube.com/shorts/yt-123",
    });
    const [token, consulta] = plataforma.peticiones;
    expect([token?.metodo, token?.ruta]).toEqual(["POST", "/token"]);
    expect([consulta?.metodo, consulta?.ruta]).toEqual([
      "GET",
      "/youtube/v3/videos?part=status&id=yt-123",
    ]);
    expect(consulta?.cabeceras.authorization).toBe(`Bearer ${TOKEN_YOUTUBE}`);
    expect(publicadores().youtube.sondearSoloVencidos).toBe(true);
  });

  it.each(["private", "unlisted"])("%s sigue pendiente", async (privacyStatus) => {
    plataforma.cuando("youtube:estado", estado({ uploadStatus: "processed", privacyStatus }));
    expect(await publicadores().youtube.consultar?.("yt-123")).toEqual({ estado: "pendiente" });
  });

  it.each([
    [{ uploadStatus: "rejected", rejectionReason: "duplicate" }, "duplicate"],
    [{ uploadStatus: "failed", failureReason: "codec" }, "codec"],
    [{ uploadStatus: "deleted" }, "deleted"],
  ])("%j pasa a error", async (status, razon) => {
    plataforma.cuando("youtube:estado", estado({ ...status, privacyStatus: "private" }));
    const resultado = await publicadores().youtube.consultar?.("yt-123");
    expect(resultado).toMatchObject({ estado: "error" });
    expect(JSON.stringify(resultado)).toContain(razon);
  });

  it.each(["401", { estado: 403 }] as const)(
    "sin permiso de lectura (%j) sigue pendiente",
    async (accion) => {
      plataforma.cuando("youtube:estado", accion);
      expect(await publicadores().youtube.consultar?.("yt-123")).toEqual({ estado: "pendiente" });
    },
  );

  it("sin items o sin status sigue pendiente", async () => {
    plataforma.cuando("youtube:estado", { cuerpo: { items: [] } });
    expect(await publicadores().youtube.consultar?.("yt-123")).toEqual({ estado: "pendiente" });
    plataforma.cuando("youtube:estado", { cuerpo: { items: [{ id: "yt-123" }] } });
    expect(await publicadores().youtube.consultar?.("yt-123")).toEqual({ estado: "pendiente" });
  });

  it("un 5xx lanza un error sin fugar credenciales", async () => {
    plataforma.cuando("youtube:estado", "5xx");
    const error = await publicadores()
      .youtube.consultar?.("yt-123")
      .then(
        () => null,
        (e: unknown) => e as Error,
      );
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).toContain("YouTube respondió");
    sinFugas(error?.message ?? "");
  });
});

describe("Facebook", () => {
  it("inicia, sube y programa con las peticiones exactas", async () => {
    const { ctx, puntos } = contexto();
    const resultado = await publicadores().facebook.publicar(episodio, ctx);

    expect(resultado).toMatchObject({ estado: "programado", idRemoto: "fb-video-1", url: null });
    const [inicio, subida, fin] = plataforma.peticiones;
    expect([inicio?.metodo, inicio?.ruta]).toEqual([
      "POST",
      `/v24.0/${SECRETOS.META_PAGE_ID}/video_reels`,
    ]);
    expect(formulario(inicio?.cuerpo)).toEqual({
      upload_phase: "start",
      access_token: SECRETOS.META_PAGE_ACCESS_TOKEN,
    });
    expect(subida?.metodo).toBe("POST");
    expect(subida?.cabeceras).toMatchObject({
      authorization: `OAuth ${SECRETOS.META_PAGE_ACCESS_TOKEN}`,
      offset: "0",
      file_size: String(BYTES.length),
      "content-type": "application/octet-stream",
    });
    expect(subida?.cuerpo.equals(BYTES)).toBe(true);
    expect(fin?.ruta).toBe(`/v24.0/${SECRETOS.META_PAGE_ID}/video_reels`);
    expect(formulario(fin?.cuerpo)).toEqual({
      upload_phase: "finish",
      video_state: "SCHEDULED",
      scheduled_publish_time: String(Date.parse("2030-01-19T15:00:00-06:00") / 1000),
      description: "Los leones duermen mucho.\n\n#leones #niños",
      is_ai_generated: "true",
      video_id: "fb-video-1",
      access_token: SECRETOS.META_PAGE_ACCESS_TOKEN,
    });
    conLongitudExacta();
    expect(puntos).toEqual([
      { idRemoto: "fb-video-1", antes: ["facebook:inicio", "facebook:subida"] },
    ]);
  });

  it("success=false al subir es un fallo seguro", async () => {
    plataforma.cuando("facebook:subida", { cuerpo: { success: false } });
    const { ctx, puntos } = contexto();
    const error = await fallo(publicadores().facebook.publicar(episodio, ctx));
    expect(error.tipo).toBe("seguro");
    expect(puntos).toEqual([]);
    expect(plataforma.de("facebook:finish")).toEqual([]);
  });

  it("sin confirmación al programar queda incierto con el video_id", async () => {
    plataforma.cuando("facebook:finish", { cuerpo: { success: false } });
    const error = await fallo(publicadores().facebook.publicar(episodio, contexto().ctx));
    expect(error).toMatchObject({ tipo: "incierto", idRemoto: "fb-video-1" });
  });

  it("respeta META_GRAPH_VERSION y rechaza una con forma rara", async () => {
    const con = (version: string) =>
      publicadores({}, { ...SECRETOS, META_GRAPH_VERSION: version }).facebook;
    await con("v30.1").publicar(episodio, contexto().ctx);
    expect(plataforma.peticiones[0]?.ruta).toContain("/v30.1/");
    const antes = plataforma.peticiones.length;
    const error = await fallo(con("v1.0/../../x").publicar(episodio, contexto().ctx));
    expect(error.tipo).toBe("seguro");
    expect(plataforma.peticiones.length).toBe(antes);
  });
});

describe("Instagram", () => {
  it("crea el contenedor, sube, espera, publica y pide el enlace", async () => {
    plataforma.cuando(
      "instagram:estado",
      { cuerpo: { status_code: "IN_PROGRESS" } },
      { cuerpo: { status_code: "FINISHED" } },
    );
    const { ctx, puntos } = contexto();
    const resultado = await publicadores().instagram.publicar(episodio, ctx);

    expect(resultado).toEqual({
      estado: "publicado",
      idRemoto: "ig-media-1",
      url: "https://www.instagram.com/reel/abc/",
      nota: "Publicado.",
    });
    expect(plataforma.pasos()).toEqual([
      "instagram:inicio",
      "instagram:subida",
      "instagram:estado",
      "instagram:estado",
      "instagram:publicar",
      "instagram:enlace",
    ]);
    const [inicio, subida, estado, , publicar, enlace] = plataforma.peticiones;
    expect(inicio?.ruta).toBe(`/v24.0/${SECRETOS.META_IG_USER_ID}/media`);
    expect(formulario(inicio?.cuerpo)).toEqual({
      media_type: "REELS",
      upload_type: "resumable",
      caption: "Los leones duermen mucho.\n\n#leones #niños",
      share_to_feed: "true",
      is_ai_generated: "true",
      access_token: SECRETOS.META_PAGE_ACCESS_TOKEN,
    });
    expect(subida?.cabeceras).toMatchObject({
      authorization: `OAuth ${SECRETOS.META_PAGE_ACCESS_TOKEN}`,
      offset: "0",
      file_size: String(BYTES.length),
    });
    expect(subida?.cuerpo.equals(BYTES)).toBe(true);
    expect([estado?.metodo, estado?.ruta]).toEqual([
      "GET",
      "/v24.0/ig-contenedor-1?fields=status_code",
    ]);
    expect(estado?.cabeceras.authorization).toBe(`Bearer ${SECRETOS.META_PAGE_ACCESS_TOKEN}`);
    expect(publicar?.ruta).toBe(`/v24.0/${SECRETOS.META_IG_USER_ID}/media_publish`);
    expect(formulario(publicar?.cuerpo)).toEqual({
      creation_id: "ig-contenedor-1",
      access_token: SECRETOS.META_PAGE_ACCESS_TOKEN,
    });
    expect(enlace?.ruta).toBe("/v24.0/ig-media-1?fields=permalink");
    conLongitudExacta();
    expect(puntos.map((p) => p.idRemoto)).toEqual(["ig-contenedor-1"]);
    expect(puntos[0]?.antes).not.toContain("instagram:publicar");
  });

  it("sin `uri` usa la dirección de rupload", async () => {
    plataforma.cuando("instagram:inicio", { cuerpo: { id: "ig-contenedor-1" } });
    await publicadores().instagram.publicar(episodio, contexto().ctx);
    expect(plataforma.de("instagram:subida")[0]?.ruta).toBe("/ig-api-upload/v24.0/ig-contenedor-1");
    expect(DESTINOS.subidaMeta).toBe("https://rupload.facebook.com");
  });

  it.each([
    ["ERROR", 1],
    ["EXPIRED", 1],
    ["IN_PROGRESS", 3],
  ])("con estado %s no publica (fallo seguro)", async (codigo, consultas) => {
    plataforma.cuando("instagram:estado", { cuerpo: { status_code: codigo } });
    const { ctx, puntos } = contexto();
    const error = await fallo(publicadores().instagram.publicar(episodio, ctx));
    expect(error.tipo).toBe("seguro");
    expect(plataforma.de("instagram:estado")).toHaveLength(consultas);
    expect(puntos).toEqual([]);
    expect(plataforma.de("instagram:publicar")).toEqual([]);
  });

  it.each(["5xx", "cortar"] as const)("sin enlace (%s) queda programado con nota", async (modo) => {
    plataforma.cuando("instagram:enlace", modo);
    const resultado = await publicadores().instagram.publicar(episodio, contexto().ctx);
    expect(resultado).toEqual({
      estado: "programado",
      idRemoto: "ig-media-1",
      url: null,
      nota: "Publicado, sin enlace: cópialo desde Instagram.",
    });
  });
});

describe("TikTok", () => {
  const troceo = { maximoUnico: 150_000, trozo: 100_000 };

  it("calcula los trozos reales de 64 MiB / 32 MiB", () => {
    const MiB = 1024 * 1024;
    expect(TROCEO).toEqual({ maximoUnico: 64 * MiB, trozo: 32 * MiB });
    expect(origenTiktok(64 * MiB)).toMatchObject({
      chunk_size: 64 * MiB,
      total_chunk_count: 1,
    });
    expect(origenTiktok(64 * MiB + 1)).toMatchObject({
      chunk_size: 32 * MiB,
      total_chunk_count: 2,
    });
    expect(origenTiktok(100 * MiB).total_chunk_count).toBe(3);
  });

  it("renueva el token, inicia y sube por trozos; el punto va antes del último", async () => {
    const { ctx, puntos, progresos } = contexto();
    const resultado = await publicadores({ troceo }).tiktok.publicar(episodio, ctx);

    expect(resultado).toEqual({
      estado: "aprobado",
      idRemoto: "tt-publicacion-1",
      url: null,
      nota: "En el buzón de TikTok: termina en el celular y luego márcalo aquí.",
    });
    const [token, inicio, ...trozos] = plataforma.peticiones;
    expect(token?.ruta).toBe("/v2/oauth/token/");
    expect(formulario(token?.cuerpo)).toEqual({
      client_key: SECRETOS.TIKTOK_CLIENT_KEY,
      client_secret: SECRETOS.TIKTOK_CLIENT_SECRET,
      grant_type: "refresh_token",
      refresh_token: SECRETOS.TIKTOK_REFRESH_TOKEN,
    });
    expect(inicio?.ruta).toBe("/v2/post/publish/inbox/video/init/");
    expect(inicio?.cabeceras.authorization).toBe(`Bearer ${TOKEN_TIKTOK}`);
    expect(JSON.parse(String(inicio?.cuerpo))).toEqual({
      source_info: {
        source: "FILE_UPLOAD",
        video_size: 300_000,
        chunk_size: 100_000,
        total_chunk_count: 3,
      },
    });
    expect(trozos.map((t) => [t.metodo, t.cabeceras["content-range"]])).toEqual([
      ["PUT", "bytes 0-99999/300000"],
      ["PUT", "bytes 100000-199999/300000"],
      ["PUT", "bytes 200000-299999/300000"],
    ]);
    expect(trozos.every((t) => t.cabeceras["content-type"] === "video/mp4")).toBe(true);
    expect(trozos.every((t) => t.cabeceras.authorization === undefined)).toBe(true);
    expect(Buffer.concat(trozos.map((t) => t.cuerpo)).equals(BYTES)).toBe(true);
    conLongitudExacta();
    expect(puntos.map((p) => p.idRemoto)).toEqual(["tt-publicacion-1"]);
    expect(puntos[0]?.antes.filter((p) => p === "tiktok:trozo")).toHaveLength(2);
    expect(progresos.at(-1)).toEqual([300_000, 300_000]);
  });

  it.each(
    (["primero", "intermedio"] as const).flatMap((trozo) =>
      (["401", "4xx", "5xx", "cortar"] as const).map((accion) => [trozo, accion] as const),
    ),
  )("el trozo %s (no final) con %s es seguro y no llega al punto", async (trozo, accion) => {
    const previos: Accion[] = trozo === "primero" ? [] : [{ estado: 206 }];
    plataforma.cuando("tiktok:trozo", ...previos, accion);
    const { ctx, puntos } = contexto();
    const error = await fallo(publicadores({ troceo }).tiktok.publicar(episodio, ctx));
    expect(error.tipo).toBe("seguro");
    expect(error.idRemoto).toBeUndefined();
    expect(puntos).toEqual([]);
    expect(plataforma.de("tiktok:trozo")).toHaveLength(previos.length + 1);
    sinFugas(error.message);
  });

  it("el último trozo se lleva el sobrante", async () => {
    await publicadores({ troceo: { maximoUnico: 150_000, trozo: 140_000 } }).tiktok.publicar(
      episodio,
      contexto().ctx,
    );
    expect(plataforma.de("tiktok:trozo").map((t) => t.cuerpo.length)).toEqual([140_000, 160_000]);
  });

  it("con solo TIKTOK_ACCESS_TOKEN no renueva", async () => {
    const env = { TIKTOK_ACCESS_TOKEN: "token-directo-tiktok" };
    await publicadores({}, env).tiktok.publicar(episodio, contexto().ctx);
    expect(plataforma.pasos()).toEqual(["tiktok:inicio", "tiktok:trozo"]);
    expect(plataforma.peticiones[0]?.cabeceras.authorization).toBe("Bearer token-directo-tiktok");
  });
});

interface Caso {
  red: Red;
  /** Pasos previos al punto sin retorno. */
  antes: string[];
  /** El paso irreversible. */
  despues: string;
}

const CASOS: Caso[] = [
  { red: "youtube", antes: ["youtube:token", "youtube:inicio"], despues: "youtube:subida" },
  { red: "facebook", antes: ["facebook:inicio", "facebook:subida"], despues: "facebook:finish" },
  {
    red: "instagram",
    antes: ["instagram:inicio", "instagram:subida", "instagram:estado"],
    despues: "instagram:publicar",
  },
  { red: "tiktok", antes: ["tiktok:token", "tiktok:inicio"], despues: "tiktok:trozo" },
];

const FALLOS: Accion[] = ["401", "4xx", "5xx", "cortar", "colgar"];
const TIEMPOS = { inactividadMs: 300, respuestaMs: 300 };

describe.each(CASOS)("clasificación de fallos en $red", ({ red, antes, despues }) => {
  it.each(antes.flatMap((paso) => FALLOS.map((accion) => [paso, accion] as const)))(
    "%s con %s, antes del punto, es seguro",
    async (paso, accion) => {
      plataforma.cuando(paso, accion);
      const { ctx, puntos } = contexto();
      const error = await fallo(publicadores({ tiempos: TIEMPOS })[red].publicar(episodio, ctx));
      expect(error.tipo).toBe("seguro");
      expect(puntos).toEqual([]);
      expect(plataforma.de(despues)).toEqual([]);
      sinFugas(error.message);
    },
  );

  it.each(FALLOS)("el paso irreversible con %s", async (accion) => {
    plataforma.cuando(despues, accion);
    const { ctx, puntos } = contexto();
    const error = await fallo(publicadores({ tiempos: TIEMPOS })[red].publicar(episodio, ctx));
    const rechazoSeguro = red === "youtube" && (accion === "401" || accion === "4xx");
    expect(error.tipo).toBe(rechazoSeguro ? "seguro" : "incierto");
    expect(puntos).toHaveLength(1);
    expect(plataforma.de(despues)).toHaveLength(1);
    sinFugas(error.message);
  });

  it("si no se puede persistir el punto, lo irreversible no sale", async () => {
    const { ctx } = contexto({
      puntoSinRetorno: async () => {
        throw new Error("disco lleno");
      },
    });
    const error = await fallo(publicadores()[red].publicar(episodio, ctx));
    expect(error.tipo).toBe("seguro");
    expect(plataforma.de(despues)).toEqual([]);
  });

  it("no sigue redirecciones", async () => {
    const paso = antes.at(-1) as string;
    plataforma.cuando(paso, {
      estado: 307,
      cabeceras: { Location: `${ajena.origen}/otra` },
    });
    const error = await fallo(publicadores()[red].publicar(episodio, contexto().ctx));
    expect(error.tipo).toBe("seguro");
    expect(ajena.peticiones).toEqual([]);
    expect(plataforma.de(paso)).toHaveLength(1);
  });

  it("sin credenciales no hace ninguna petición", async () => {
    const error = await fallo(publicadores({}, {})[red].publicar(episodio, contexto().ctx));
    expect(error.tipo).toBe("seguro");
    expect(plataforma.peticiones).toEqual([]);
  });
});

describe("URL de subida a un host ajeno: se rechaza sin enviarle nada", () => {
  const CON_SUBIDA: [Red, string, (url: string) => Accion][] = [
    ["youtube", "youtube:inicio", (url) => ({ cabeceras: { Location: url } })],
    ["facebook", "facebook:inicio", (url) => ({ cuerpo: { video_id: "1", upload_url: url } })],
    ["instagram", "instagram:inicio", (url) => ({ cuerpo: { id: "1", uri: url } })],
    [
      "tiktok",
      "tiktok:inicio",
      (url) => ({ cuerpo: { data: { publish_id: "1", upload_url: url } } }),
    ],
  ];

  it.each(CON_SUBIDA)("%s", async (red, paso, respuesta) => {
    plataforma.cuando(paso, respuesta(`${ajena.origen}/robo`));
    const { ctx, puntos } = contexto();
    const error = await fallo(publicadores()[red].publicar(episodio, ctx));
    expect(error.tipo).toBe("seguro");
    expect(error.message).toContain("no se envió nada");
    expect(ajena.peticiones).toEqual([]);
    expect(plataforma.pasos().at(-1)).toBe(paso);
    expect(puntos).toEqual([]);
  });

  it.each([
    "https://googleapis.com.atacante.example/x",
    "https://atacantegoogleapis.com/x",
    "http://www.googleapis.com/x",
    "https://usuario:clave@www.googleapis.com/x",
    "https://www.googleapis.com:8443/x",
    "https://googleapis.com/x",
    "no es una url",
  ])("no admite %s", (url) => {
    expect(() => crearClienteHttp().validarSubida(url, "googleapis.com")).toThrow(
      "no se envió nada",
    );
  });

  it.each([
    ["https://www.googleapis.com/upload?upload_id=1", "googleapis.com"],
    ["https://rupload.facebook.com/video-upload/v24.0/1", "facebook.com"],
    ["https://open-upload.tiktokapis.com/video/?upload_id=1", "tiktokapis.com"],
  ])("admite %s", (url, dominio) => {
    expect(crearClienteHttp().validarSubida(url, dominio).href).toBe(url);
  });
});

describe("cliente HTTP", () => {
  it("solo usa HTTPS salvo en los orígenes de prueba", async () => {
    await expect(crearClienteHttp().pedir("GET", `${plataforma.origen}/token`)).rejects.toThrow(
      "Solo se permite HTTPS.",
    );
    expect(plataforma.peticiones).toEqual([]);
  });

  it("rechaza respuestas de más de 1 MB", async () => {
    plataforma.cuando("youtube:token", { cuerpo: "x".repeat(MAXIMO_RESPUESTA + 1) });
    const cliente = crearClienteHttp([plataforma.origen]);
    await expect(cliente.pedir("GET", `${plataforma.origen}/token`)).rejects.toThrow(
      "demasiado grande",
    );
  });

  it("falla si el archivo no mide lo declarado", async () => {
    const cliente = crearClienteHttp([plataforma.origen]);
    await expect(
      cliente.pedir("PUT", `${plataforma.origen}/subida/youtube`, {
        cuerpo: { flujo: () => createReadStream(video), tamano: BYTES.length + 5 },
      }),
    ).rejects.toThrow("cambió de tamaño");
  });

  it("los destinos reales son los del plan", () => {
    expect(DESTINOS).toEqual({
      oauthGoogle: "https://oauth2.googleapis.com",
      apiGoogle: "https://www.googleapis.com",
      graph: "https://graph.facebook.com",
      subidaMeta: "https://rupload.facebook.com",
      tiktok: "https://open.tiktokapis.com",
      zernio: "https://api.zernio.com/v2",
      origenesDePrueba: [],
    });
  });
});

describe("simulación (dry-run)", () => {
  it.each(["real", "simulador", "desactivada"] as const)(
    "en modo %s no hace red ni expone ids o tokens",
    (modo) => {
      const todos = publicadores({ modo });
      for (const red of REDES) {
        const simulacion = todos[red].simular(episodio, AHORA);
        expect(simulacion.listo).toBe(true);
        const texto = JSON.stringify(simulacion);
        for (const secreto of Object.values(SECRETOS)) expect(texto).not.toContain(secreto);
      }
      expect(JSON.stringify(todos.facebook.simular(episodio, AHORA))).toContain("{META_PAGE_ID}");
      expect(plataforma.peticiones).toEqual([]);
    },
  );

  it("marca como no lista una fecha pasada o sin credenciales", () => {
    const simulacion = publicadores({}, {}).facebook.simular(
      episodio,
      new Date("2031-01-01T00:00:00Z"),
    );
    expect(simulacion.listo).toBe(false);
    expect(simulacion.checks.filter((c) => !c.ok)).toHaveLength(2);
  });
});

describe("comprobar", () => {
  it("YouTube pide un token y Meta el id; TikTok no se comprueba", async () => {
    const todos = publicadores();
    expect(await todos.youtube.comprobar()).toMatchObject({ ok: true });
    expect(await todos.facebook.comprobar()).toMatchObject({ ok: true });
    expect(await todos.instagram.comprobar()).toMatchObject({ ok: true });
    expect(await todos.tiktok.comprobar()).toBeNull();
    expect(plataforma.peticiones.map((p) => [p.metodo, p.ruta])).toEqual([
      ["POST", "/token"],
      ["GET", `/v24.0/${SECRETOS.META_PAGE_ID}?fields=id`],
      ["GET", `/v24.0/${SECRETOS.META_IG_USER_ID}?fields=id`],
    ]);
  });

  it("recuerda el resultado 60 segundos", async () => {
    let ahora = AHORA.getTime();
    const todos = publicadores({ reloj: { ahora: () => new Date(ahora) } });
    await todos.youtube.comprobar();
    ahora += 59_000;
    await todos.youtube.comprobar();
    expect(plataforma.peticiones).toHaveLength(1);
    ahora += 1000;
    await todos.youtube.comprobar();
    expect(plataforma.peticiones).toHaveLength(2);
  });

  it("un rechazo no filtra credenciales", async () => {
    plataforma.cuando("youtube:token", "401");
    plataforma.cuando("meta:comprobar", "401");
    for (const red of ["youtube", "facebook"] as const) {
      const resultado = await publicadores()[red].comprobar();
      expect(resultado?.ok).toBe(false);
      sinFugas(resultado?.mensaje ?? "");
    }
  });

  it.each(["simulador", "desactivada"] as const)("en %s nunca hace red", async (modo) => {
    for (const publicador of Object.values(publicadores({ modo }))) {
      expect(await publicador.comprobar()).toBeNull();
    }
    expect(plataforma.peticiones).toEqual([]);
  });
});

describe("simulador y desactivada", () => {
  it("el simulador no toca la red aunque haya credenciales", async () => {
    const todos = publicadores({ modo: "simulador", pausaSimuladorMs: 1 });
    for (const red of REDES) {
      const { ctx, progresos, puntos } = contexto();
      const resultado = await todos[red].publicar(episodio, ctx);
      expect(resultado.idRemoto).toContain(`sim-${red}-`);
      expect(progresos).toHaveLength(4);
      expect(puntos).toHaveLength(1);
    }
    expect(plataforma.peticiones).toEqual([]);
  });

  it.each([
    ["fallo", "seguro", 0],
    ["incierto", "incierto", 1],
  ] as const)("guion %s → %s", async (guion, tipo, puntosEsperados) => {
    const todos = publicadores({
      modo: "simulador",
      guion: { facebook: guion },
      pausaSimuladorMs: 1,
    });
    const { ctx, puntos } = contexto();
    const error = await fallo(todos.facebook.publicar(episodio, ctx));
    expect(error.tipo).toBe(tipo);
    expect(puntos).toHaveLength(puntosEsperados);
  });

  it("guion colgado llega al punto y espera hasta que lo interrumpen", async () => {
    const control = new AbortController();
    const todos = publicadores({
      modo: "simulador",
      guion: { youtube: "colgado" },
      pausaSimuladorMs: 1,
    });
    const { ctx, puntos } = contexto({ senal: control.signal });
    let terminado = false;
    const promesa = fallo(todos.youtube.publicar(episodio, ctx)).finally(() => {
      terminado = true;
    });
    await esperar(150);
    expect(puntos).toHaveLength(1);
    expect(terminado).toBe(false);
    control.abort();
    expect((await promesa).tipo).toBe("incierto");
  });

  it("desactivada no tiene camino hacia la red", async () => {
    for (const publicador of Object.values(publicadores({ modo: "desactivada" }))) {
      const error = await fallo(publicador.publicar(episodio, contexto().ctx));
      expect(error.tipo).toBe("seguro");
    }
    expect(plataforma.peticiones).toEqual([]);
  });
});

describe("simulador: credenciales", () => {
  it.each(REDES)("%s no da por presentes unas credenciales que no comprueba", (red) => {
    const { checks } = publicadores({ modo: "simulador" }, {})[red].simular(episodio, AHORA);
    expect(checks).toContainEqual({
      ok: true,
      neutro: true,
      texto: "Credenciales: no se comprueban en simulador.",
    });
    expect(checks.map((c) => c.texto)).not.toContain("Credenciales presentes.");
  });

  it("desactivada sí las comprueba y dice cuáles faltan", () => {
    const { checks } = publicadores({ modo: "desactivada" }, {}).youtube.simular(episodio, AHORA);
    expect(checks.some((c) => c.texto.startsWith("Faltan variables:"))).toBe(true);
  });
});
