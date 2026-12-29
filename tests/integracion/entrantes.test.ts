import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { crearCasosEntrantes, type ListaEntrantes } from "../../src/server/casos/entrantes.ts";
import { sha256DeMedio } from "../../src/server/casos/hashes.ts";
import { sincronizarLista } from "../../src/server/casos/lista.ts";
import { crearMediosDisco } from "../../src/server/medios/disco.ts";
import type { Entrante } from "../../src/server/puertos/almacen.ts";
import { codigoDe, crearAppPrueba, type OpcionesApp } from "../apoyo/app.ts";
import { AHORA } from "../apoyo/fabricas.ts";
import { publicacionMd } from "../apoyo/publicacion-md.ts";
import type { Raiz } from "../apoyo/raiz.ts";

const nombreDe = (numero: number) => `${String(numero).padStart(3, "0")}-animal-${numero}`;
const videoDe = (carpeta: string, version = 1) => `out/${carpeta}/${carpeta}-v${version}.mp4`;

async function carpeta(raiz: Raiz, numero: number, md: string | null = publicacionMd(numero)) {
  const nombre = nombreDe(numero);
  await raiz.escribir(videoDe(nombre), `video ficticio ${numero}`);
  await raiz.escribir(`out/${nombre}/portada-${nombre}-1080x1920.png`, `portada ${numero}`);
  if (md !== null) await raiz.escribir(`out/${nombre}/publicacion.md`, md);
  return nombre;
}

async function montar(opciones: OpcionesApp = {}) {
  const app = await crearAppPrueba({ episodios: 1, ...opciones });
  await app.almacen.transaccion((tx) => tx.ajustes.guardar("modo", "independiente"));
  const medios = crearMediosDisco(app.raiz.raiz);
  const deps = {
    almacen: app.almacen,
    medios,
    hash: (ruta: string) => sha256DeMedio(medios, ruta),
    reloj: { ahora: () => AHORA },
  };
  const sincronizar = () => sincronizarLista(deps, { aplicar: true });
  const bandeja = () => app.almacen.leer((tx) => tx.entrantes.listar());
  const entrante = async (n: number): Promise<Entrante> =>
    (await bandeja()).find((e) => e.numero === n) as Entrante;
  const episodios = () => app.almacen.leer((tx) => tx.episodios.listar());
  return { ...app, sincronizar, bandeja, entrante, episodios };
}

const FECHA = "2030-04-01T09:30:00-06:00";
const aceptar = (b: Awaited<ReturnType<typeof montar>>, n: number, fechaHora = FECHA) =>
  b.pedir("POST", `/api/entrantes/${b.idDe(n)}/aceptar`, { cuerpo: { fechaHora } });
const devolver = (b: Awaited<ReturnType<typeof montar>>, n: number, nota = "Corrige el final.") =>
  b.pedir("POST", `/api/entrantes/${b.idDe(n)}/devolver`, { cuerpo: { nota } });

describe("bandeja: entrada desde out/", () => {
  it("un confirmado nuevo entra una sola vez y no es episodio", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);

    await b.sincronizar();
    const primera = await b.entrante(5);
    const otra = await b.sincronizar();

    expect(otra).toMatchObject({ nuevos: [], porRevisar: 1 });
    expect(await b.entrante(5)).toEqual(primera);
    expect(await b.episodios()).toHaveLength(1);
    const lista = (await b.pedir("GET", "/api/episodios")).json<{ episodios: unknown[] }>();
    expect(lista.episodios).toHaveLength(1);
  });

  it("un cambio de texto en publicacion.md actualiza la entrada sin duplicarla", async () => {
    const b = await montar();
    const nombre = await carpeta(b.raiz, 5);
    await b.sincronizar();

    await b.raiz.escribir(
      `out/${nombre}/publicacion.md`,
      publicacionMd(5).replace("Texto de Facebook.", "Texto nuevo."),
    );
    const otra = await b.sincronizar();

    expect(otra).toMatchObject({ nuevos: [], porRevisar: 1 });
    expect((await b.entrante(5)).datos.redes.facebook.texto).toContain("Texto nuevo.");
    expect(await b.bandeja()).toHaveLength(1);
  });

  it("si deja de estar confirmada o desaparece, se retira sin tocar episodios", async () => {
    const b = await montar();
    const cuatro = await carpeta(b.raiz, 4);
    const seis = await carpeta(b.raiz, 6);
    await b.sincronizar();
    const antes = await b.episodios();

    await b.raiz.escribir(
      `out/${cuatro}/publicacion.md`,
      publicacionMd(4, { vinietas: ["- Confirmado: no"] }),
    );
    await b.raiz.escribir(`out/${seis}/publicacion.md`, publicacionMd(6, { vinietas: [] }));
    const otra = await b.sincronizar();

    expect(otra).toMatchObject({ retirados: ["ep04-animal-4", "ep06-animal-6"], porRevisar: 0 });
    expect(await b.bandeja()).toEqual([]);
    expect(await b.episodios()).toEqual(antes);
  });

  it("la vista previa informa «Por revisar» y «Devueltos» y no escribe", async () => {
    const b = await montar();
    await carpeta(b.raiz, 4);
    await carpeta(b.raiz, 6);
    await b.sincronizar();
    await devolver(b, 6);
    await carpeta(b.raiz, 8);

    const previa = await sincronizarLista(
      {
        almacen: b.almacen,
        medios: crearMediosDisco(b.raiz.raiz),
        hash: (ruta) => sha256DeMedio(crearMediosDisco(b.raiz.raiz), ruta),
        reloj: { ahora: () => AHORA },
      },
      { aplicar: false },
    );

    expect(previa).toMatchObject({ nuevos: ["ep08-animal-8"], porRevisar: 2, devueltos: 1 });
    expect(await b.bandeja()).toHaveLength(2);
  });
});

describe("bandeja: devueltos", () => {
  it("no reaparece mientras el video no cambie", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await b.sincronizar();
    expect((await devolver(b, 5)).statusCode).toBe(200);

    const otra = await b.sincronizar();

    expect(otra).toMatchObject({ nuevos: [], porRevisar: 0, devueltos: 1 });
    expect(await b.entrante(5)).toMatchObject({ estado: "devuelto", nota: "Corrige el final." });
  });

  it("una versión nueva del video lo reabre conservando la nota anterior", async () => {
    const b = await montar();
    const nombre = await carpeta(b.raiz, 5);
    await b.sincronizar();
    const antes = await b.entrante(5);
    await devolver(b, 5);

    await b.raiz.escribir(videoDe(nombre, 2), "segunda versión");
    const otra = await b.sincronizar();

    expect(otra).toMatchObject({ nuevos: ["ep05-animal-5"], porRevisar: 1, devueltos: 0 });
    const ahora = await b.entrante(5);
    expect(ahora).toMatchObject({
      estado: "por_revisar",
      nota: "Corrige el final.",
      video: videoDe(nombre, 2),
    });
    expect(ahora.videoSha256).not.toBe(antes.videoSha256);
  });

  it("corregir los textos de publicacion.md también lo reabre", async () => {
    const b = await montar();
    const nombre = await carpeta(b.raiz, 5);
    await b.sincronizar();
    await devolver(b, 5);

    await b.raiz.escribir(
      `out/${nombre}/publicacion.md`,
      publicacionMd(5).replace("Texto de Facebook.", "Texto corregido."),
    );
    const otra = await b.sincronizar();

    expect(otra).toMatchObject({ nuevos: ["ep05-animal-5"], porRevisar: 1, devueltos: 0 });
    expect(await b.entrante(5)).toMatchObject({ estado: "por_revisar", nota: "Corrige el final." });
  });

  it("si se quita y se vuelve a poner «Confirmado: sí», se reabre aunque el video sea el mismo", async () => {
    const b = await montar();
    const nombre = await carpeta(b.raiz, 5);
    await b.sincronizar();
    await devolver(b, 5);

    await b.raiz.escribir(
      `out/${nombre}/publicacion.md`,
      publicacionMd(5, { vinietas: ["- Confirmado: no"] }),
    );
    expect(await b.sincronizar()).toMatchObject({ devueltos: 1, porRevisar: 0 });
    await b.raiz.escribir(`out/${nombre}/publicacion.md`, publicacionMd(5));
    const otra = await b.sincronizar();

    expect(otra).toMatchObject({ nuevos: ["ep05-animal-5"], porRevisar: 1, devueltos: 0 });
    expect(await b.entrante(5)).toMatchObject({ estado: "por_revisar", nota: "Corrige el final." });
  });
});

describe("bandeja: aceptar", () => {
  it("crea un solo episodio borrador con la fecha elegida y lo anota", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await b.sincronizar();

    const respuesta = await aceptar(b, 5);

    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.json()).toEqual({ episodioId: "ep05-animal-5" });
    const episodio = await b.guardado(5);
    expect(episodio).toMatchObject({
      numero: 5,
      fechaHora: FECHA,
      aprobacion: null,
      video: videoDe(nombreDe(5)),
    });
    expect(Object.values(episodio.redes).map((r) => r.estado)).toEqual(Array(4).fill("borrador"));
    expect(await b.entrante(5)).toMatchObject({ estado: "aceptado" });
    const propios = (await b.eventos("creacion")).filter((e) => e.origen === "v2");
    expect(propios).toMatchObject([{ actor: "revision", episodioId: "ep05-animal-5" }]);
    // Entra al calendario como cualquier borrador.
    const lista = (await b.pedir("GET", "/api/episodios")).json<{ episodios: { id: string }[] }>();
    expect(lista.episodios.map((e) => e.id)).toContain("ep05-animal-5");
  });

  it("aceptar dos veces da 409 y no duplica", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await b.sincronizar();
    await aceptar(b, 5);

    const otra = await aceptar(b, 5);

    expect([otra.statusCode, codigoDe(otra)]).toEqual([409, "bloqueado"]);
    expect(await b.episodios()).toHaveLength(2);
  });

  it("dos aceptaciones simultáneas crean un solo episodio", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await b.sincronizar();

    const [a, c] = await Promise.all([aceptar(b, 5), aceptar(b, 5)]);

    expect([a.statusCode, c.statusCode].sort()).toEqual([200, 409]);
    expect(await b.episodios()).toHaveLength(2);
  });

  it("revalida el número y el video: si ya existen, 409", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await carpeta(b.raiz, 6);
    await b.sincronizar();
    const cinco = await b.entrante(5);
    const seis = await b.entrante(6);
    // Un episodio creado a mano con el mismo número, y otro con el mismo video.
    await b.almacen.transaccion(async (tx) => {
      const [base] = await tx.episodios.listar();
      if (!base) throw new Error("Falta el episodio de base.");
      await tx.episodios.insertar({
        ...base,
        id: "ep05-otro",
        numero: 5,
        video: "projects/x/out/x-v1.mp4",
        videoSha256: "9".repeat(64),
      });
      await tx.episodios.insertar({
        ...base,
        id: "ep20-otro",
        numero: 20,
        video: "projects/y/out/y-v1.mp4",
        videoSha256: seis.videoSha256,
      });
    });

    const porNumero = await aceptar(b, 5);
    const porVideo = await aceptar(b, 6);

    expect([porNumero.statusCode, codigoDe(porNumero)]).toEqual([409, "bloqueado"]);
    expect(porNumero.json<{ error: { mensaje: string } }>().error.mensaje).toContain("ep05-otro");
    expect([porVideo.statusCode, codigoDe(porVideo)]).toEqual([409, "bloqueado"]);
    expect(cinco.estado).toBe("por_revisar");
    expect(await b.entrante(5)).toMatchObject({ estado: "por_revisar" });
    expect(await b.entrante(6)).toMatchObject({ estado: "por_revisar" });
  });

  it("si el video cambió desde que entró, 409 y no crea nada", async () => {
    const b = await montar();
    const nombre = await carpeta(b.raiz, 5);
    await b.sincronizar();

    await b.raiz.escribir(videoDe(nombre), "otros bytes");
    const respuesta = await aceptar(b, 5);

    expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([409, "bloqueado"]);
    expect(await b.episodios()).toHaveLength(1);
  });

  it("valida la fecha y el id; lo desconocido es 404", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await b.sincronizar();

    const mala = await aceptar(b, 5, "mañana");
    const noExiste = await aceptar(b, 99);
    const idMalo = await b.pedir("POST", "/api/entrantes/..%2Fx/aceptar", {
      cuerpo: { fechaHora: FECHA },
    });

    expect([mala.statusCode, codigoDe(mala)]).toEqual([400, "datos_invalidos"]);
    expect([noExiste.statusCode, codigoDe(noExiste)]).toEqual([404, "no_encontrado"]);
    expect(idMalo.statusCode).toBe(404);
    expect(await b.episodios()).toHaveLength(1);
  });

  it("en lote acepta con la fecha propuesta de cada uno y reporta los que fallan", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await carpeta(b.raiz, 6);
    await b.sincronizar();
    await aceptar(b, 6);

    const respuesta = await b.pedir("POST", "/api/entrantes/aceptar-lote", {
      cuerpo: { ids: [b.idDe(5), b.idDe(6), b.idDe(77)] },
    });

    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.json()).toMatchObject({
      aceptados: ["ep05-animal-5"],
      errores: [{ id: "ep06-animal-6" }, { id: "ep77-animal-77" }],
    });
    expect((await b.guardado(5)).fechaHora).toBe((await b.entrante(5)).fechaPropuesta);
    const vacio = await b.pedir("POST", "/api/entrantes/aceptar-lote", { cuerpo: { ids: [] } });
    expect(vacio.statusCode).toBe(400);
  });
});

describe("bandeja: devolver", () => {
  it("exige una nota con texto y la anota en la bitácora", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await b.sincronizar();

    for (const nota of ["", "   ", undefined]) {
      const mala = await b.pedir("POST", `/api/entrantes/${b.idDe(5)}/devolver`, {
        cuerpo: nota === undefined ? {} : { nota },
      });
      expect([mala.statusCode, codigoDe(mala)]).toEqual([400, "datos_invalidos"]);
    }
    expect(await b.entrante(5)).toMatchObject({ estado: "por_revisar", nota: null });

    const buena = await devolver(b, 5, "  Cambia el título.  ");

    expect(buena.statusCode).toBe(200);
    expect(await b.entrante(5)).toMatchObject({ estado: "devuelto", nota: "Cambia el título." });
    expect(await b.eventos("devolucion")).toMatchObject([
      { actor: "revision", datos: { entrante: "ep05-animal-5", nota: "Cambia el título." } },
    ]);
    expect(await b.episodios()).toHaveLength(1);
  });

  it("no se devuelve ni se acepta lo ya resuelto", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await b.sincronizar();
    await devolver(b, 5);

    const otra = await devolver(b, 5, "otra");
    const acepta = await aceptar(b, 5);

    expect([otra.statusCode, acepta.statusCode]).toEqual([409, 409]);
    expect(await b.entrante(5)).toMatchObject({ nota: "Corrige el final." });
  });
});

describe("API de la bandeja", () => {
  it("GET /api/entrantes separa por revisar y devueltos, sin rutas de disco", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await carpeta(b.raiz, 6);
    await b.sincronizar();
    await devolver(b, 6);

    const respuesta = await b.pedir("GET", "/api/entrantes");

    expect(respuesta.statusCode).toBe(200);
    const cuerpo = respuesta.json<{
      porRevisar: { id: string; medios: unknown; redes: Record<string, unknown> }[];
      devueltos: { id: string; nota: string }[];
    }>();
    expect(cuerpo.porRevisar.map((e) => e.id)).toEqual(["ep05-animal-5"]);
    expect(cuerpo.porRevisar[0]?.medios).toEqual({ video: true, portada: true });
    expect(Object.keys(cuerpo.porRevisar[0]?.redes ?? {})).toHaveLength(4);
    expect(cuerpo.devueltos).toMatchObject([{ id: "ep06-animal-6", nota: "Corrige el final." }]);
    expect(respuesta.body).not.toContain(b.raiz.raiz.replaceAll("\\", "\\\\"));
    expect(respuesta.body).not.toContain("out/");
  });

  it("las escrituras exigen el origen de la app (misma protección que el resto)", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await b.sincronizar();

    for (const [url, cuerpo] of [
      [`/api/entrantes/${b.idDe(5)}/aceptar`, { fechaHora: FECHA }],
      [`/api/entrantes/${b.idDe(5)}/devolver`, { nota: "x" }],
      ["/api/entrantes/aceptar-lote", { ids: [b.idDe(5)] }],
    ] as const) {
      const respuesta = await b.pedir("POST", url, { cuerpo, cabeceras: { origin: undefined } });
      expect(respuesta.statusCode).toBe(403);
    }
    expect(await b.entrante(5)).toMatchObject({ estado: "por_revisar" });
  });

  it("sirve el video y la portada del entrante con Range, y 404 si no existe", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await b.sincronizar();

    const video = await b.pedir("GET", `/media/entrantes/${b.idDe(5)}/video`, {
      cabeceras: { range: "bytes=0-4" },
    });
    const portada = await b.pedir("GET", `/media/entrantes/${b.idDe(5)}/portada`);
    const falta = await b.pedir("GET", `/media/entrantes/${b.idDe(9)}/video`);

    expect([video.statusCode, video.body]).toEqual([206, "video"]);
    expect([portada.statusCode, portada.body]).toEqual([200, "portada 5"]);
    expect(falta.statusCode).toBe(404);
  });

  it("en convivencia no se acepta nada", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await b.sincronizar();
    await b.almacen.transaccion((tx) => tx.ajustes.guardar("modo", "convivencia"));

    const respuesta = await aceptar(b, 5);

    expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([409, "bloqueado"]);
  });
});

describe("bandeja: revisión de observaciones", () => {
  it("aceptar con una fecha pasada: 400 y no crea nada", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await b.sincronizar();

    const respuesta = await aceptar(b, 5, "2029-12-31T10:00:00-06:00");

    expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([400, "datos_invalidos"]);
    expect(respuesta.json<{ error: { mensaje: string } }>().error.mensaje).toBe(
      "La fecha ya pasó: elige una posterior.",
    );
    expect(await b.episodios()).toHaveLength(1);
    expect(await b.entrante(5)).toMatchObject({ estado: "por_revisar" });
  });

  it("en lote, una fecha propuesta pasada va a errores y las demás se aceptan", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await carpeta(b.raiz, 6);
    await b.sincronizar();
    const cinco = await b.entrante(5);
    await b.almacen.transaccion((tx) =>
      tx.entrantes.guardar({ ...cinco, fechaPropuesta: "2029-01-01T15:00:00-06:00" }),
    );

    const respuesta = await b.pedir("POST", "/api/entrantes/aceptar-lote", {
      cuerpo: { ids: [b.idDe(5), b.idDe(6)] },
    });

    expect(respuesta.json()).toEqual({
      aceptados: ["ep06-animal-6"],
      errores: [{ id: "ep05-animal-5", motivo: "La fecha ya pasó: elige una posterior." }],
    });
    expect(await b.entrante(5)).toMatchObject({ estado: "por_revisar" });
  });

  it("un error inesperado en una entrada del lote no aborta el lote ni filtra detalles", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await carpeta(b.raiz, 6);
    await b.sincronizar();
    const medios = crearMediosDisco(b.raiz.raiz);
    const alFallar = vi.fn();
    const casos = crearCasosEntrantes({
      almacen: b.almacen,
      medios,
      hash: async (ruta) => {
        if (ruta.includes("005-")) throw new Error("fallo interno en C:\\secreto\\x.mp4");
        return sha256DeMedio(medios, ruta);
      },
      reloj: { ahora: () => AHORA },
      alFallar,
    });

    const resultado = await casos.aceptarLote([b.idDe(5), b.idDe(6)]);

    expect(resultado).toEqual({
      aceptados: ["ep06-animal-6"],
      errores: [{ id: "ep05-animal-5", motivo: "Ocurrió un error inesperado al aceptarlo." }],
    });
    expect(alFallar).toHaveBeenCalledOnce();
    expect(await b.entrante(5)).toMatchObject({ estado: "por_revisar" });
    expect(await b.entrante(6)).toMatchObject({ estado: "aceptado" });
  });

  it("un por_revisar cuyo SHA ya es de un episodio se retira al sincronizar", async () => {
    const b = await montar();
    await carpeta(b.raiz, 5);
    await b.sincronizar();
    const cinco = await b.entrante(5);
    await b.almacen.transaccion(async (tx) => {
      const [base] = await tx.episodios.listar();
      if (!base) throw new Error("Falta el episodio de base.");
      await tx.episodios.insertar({
        ...base,
        id: "ep20-otro",
        numero: 20,
        video: "projects/z/out/z-v1.mp4",
        videoSha256: cinco.videoSha256,
      });
    });

    const otra = await b.sincronizar();

    expect(otra.retirados).toEqual(["ep05-animal-5"]);
    expect(await b.bandeja()).toEqual([]);
  });
});

describe("bandeja: huella de la portada", () => {
  const portadaDe = (nombre: string) => `out/${nombre}/portada-${nombre}-1080x1920.png`;
  const sha = (texto: string) => createHash("sha256").update(texto).digest("hex");
  const listado = async (b: Awaited<ReturnType<typeof montar>>) =>
    (await b.pedir("GET", "/api/entrantes")).json<ListaEntrantes>();

  it("se guarda al entrar, se actualiza y la vista refleja lo que hay en disco", async () => {
    const b = await montar();
    const nombre = await carpeta(b.raiz, 5);
    await b.sincronizar();
    expect((await b.entrante(5)).portadaSha256).toBe(sha("portada 5"));

    await b.raiz.escribir(portadaDe(nombre), "portada nueva y más larga");
    expect((await listado(b)).porRevisar[0]?.portadaSha256).toBe(sha("portada nueva y más larga"));
    expect(await b.sincronizar()).toMatchObject({ nuevos: [], porRevisar: 1 });
    expect((await b.entrante(5)).portadaSha256).toBe(sha("portada nueva y más larga"));

    await rm(path.join(b.raiz.raiz, portadaDe(nombre)));
    expect((await listado(b)).porRevisar[0]?.portadaSha256).toBeNull();
  });

  it("no deja aceptar si la portada cambió desde que entró", async () => {
    const b = await montar();
    const nombre = await carpeta(b.raiz, 5);
    await b.sincronizar();
    await b.raiz.escribir(portadaDe(nombre), "otra portada distinta");

    const respuesta = await aceptar(b, 5);

    expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([409, "bloqueado"]);
    expect(respuesta.body).toContain("La portada cambió");
    expect(await b.episodios()).toHaveLength(1);
  });

  it("cambiar solo la portada reabre un devuelto", async () => {
    const b = await montar();
    const nombre = await carpeta(b.raiz, 5);
    await b.sincronizar();
    await devolver(b, 5);
    expect(await b.sincronizar()).toMatchObject({ nuevos: [], devueltos: 1 });

    await b.raiz.escribir(portadaDe(nombre), "portada corregida");

    expect(await b.sincronizar()).toMatchObject({ nuevos: ["ep05-animal-5"], porRevisar: 1 });
    expect((await b.entrante(5)).portadaSha256).toBe(sha("portada corregida"));
  });

  it("un devuelto migrado sin huella no se reabre solo, pero sí con el siguiente cambio", async () => {
    const b = await montar();
    const nombre = await carpeta(b.raiz, 5);
    await b.sincronizar();
    await devolver(b, 5);
    const devuelto = await b.entrante(5);
    await b.almacen.transaccion((tx) => tx.entrantes.guardar({ ...devuelto, portadaSha256: null }));

    expect(await b.sincronizar()).toMatchObject({ nuevos: [], devueltos: 1 });
    expect(await b.entrante(5)).toMatchObject({
      estado: "devuelto",
      portadaSha256: sha("portada 5"),
    });

    await b.raiz.escribir(portadaDe(nombre), "portada corregida");
    expect(await b.sincronizar()).toMatchObject({ nuevos: ["ep05-animal-5"] });
  });
});
