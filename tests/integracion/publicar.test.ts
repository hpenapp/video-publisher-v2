/** Barreras de `simular` y `publicar` (plan §4.6 y F4). */
import { randomUUID } from "node:crypto";
import { rm, writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import type { Red } from "../../src/compartido/redes.ts";
import type { EstadoRed } from "../../src/compartido/tipos.ts";
import { codigoDe, crearAppPrueba } from "../apoyo/app.ts";
import { fechaRelativa } from "../apoyo/fabricas.ts";
import { montarPublicacion, publicadoresEspia } from "../apoyo/publicacion.ts";

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;
/** El episodio 9 sale dentro de 9 días y 3 horas respecto al reloj de las pruebas. */
const HASTA_EP9 = 9 * DIA + 3 * HORA;

type Montaje = Awaited<ReturnType<typeof montarPublicacion>>;

const omitidasDe = (cuerpo: {
  error: { detalles: { omitidas: { red: Red; motivo: string }[] } };
}) => cuerpo.error.detalles.omitidas;

async function cambiarFecha(app: Montaje, fechaHora: string) {
  const { version } = await app.vista(9);
  await app.pedir("PUT", `/api/episodios/${app.idDe(9)}`, { cuerpo: { version, fechaHora } });
  expect((await app.aprobar(9)).statusCode).toBe(200);
}

describe("validación de la petición", () => {
  it("sin redes es 400", async () => {
    const app = await montarPublicacion();
    expect((await app.publicar(9, [])).statusCode).toBe(400);
    const simular = await app.pedir("POST", `/api/episodios/${app.idDe(9)}/simular`, {
      cuerpo: { redes: [] },
    });
    expect(simular.statusCode).toBe(400);
    expect(await app.trabajos()).toEqual([]);
  });

  it.each([undefined, "no-es-uuid", ""])("Idempotency-Key %j es 400", async (clave) => {
    const app = await montarPublicacion();
    const respuesta = await app.pedir("POST", `/api/episodios/${app.idDe(9)}/publicar`, {
      cuerpo: { redes: ["youtube"], inmediato: false, huella: (await app.vista(9)).huellaActual },
      cabeceras: { "idempotency-key": clave },
    });
    expect(respuesta.statusCode).toBe(400);
    expect(await app.trabajos()).toEqual([]);
  });

  it("desactivada responde 403 y no encola", async () => {
    const app = await montarPublicacion({ env: { VP_PUBLICACION: "desactivada" } });
    const respuesta = await app.publicar(9, ["youtube"]);
    expect(respuesta.statusCode).toBe(403);
    expect(codigoDe(respuesta)).toBe("publicacion_desactivada");
    expect(await app.trabajos()).toEqual([]);
  });

  it("un episodio inexistente es 404", async () => {
    const app = await montarPublicacion();
    const respuesta = await app.pedir("POST", "/api/episodios/ep99-nada/publicar", {
      cuerpo: { redes: ["youtube"], inmediato: false, huella: "a".repeat(64) },
      cabeceras: { "idempotency-key": randomUUID() },
    });
    expect(respuesta.statusCode).toBe(404);
  });
});

describe("elegibilidad por red", () => {
  it.each([
    ["pasada", HASTA_EP9 + HORA],
    ["a 5 minutos", HASTA_EP9 - 5 * MINUTO],
    ["a 9 minutos", HASTA_EP9 - 9 * MINUTO],
  ])("una fecha %s se omite", async (_caso, avance) => {
    const app = await montarPublicacion();
    app.avanzar(avance);
    for (const red of ["youtube", "tiktok", "facebook"] as const) {
      const respuesta = await app.publicar(9, [red]);
      expect(respuesta.statusCode).toBe(409);
      expect(omitidasDe(respuesta.json())[0]?.motivo).toContain("10 minutos");
    }
    expect(await app.trabajos()).toEqual([]);
  });

  it("a 10 minutos justos se admite", async () => {
    const app = await montarPublicacion();
    app.avanzar(HASTA_EP9 - 10 * MINUTO);
    expect((await app.publicar(9, ["youtube"])).statusCode).toBe(202);
  });

  it("Facebook más allá de 29 días se omite y las demás siguen", async () => {
    const app = await montarPublicacion();
    await cambiarFecha(app, fechaRelativa(30));
    const respuesta = await app.publicar(9, ["youtube", "facebook"]);
    expect(respuesta.statusCode).toBe(202);
    expect(respuesta.json().trabajos.map((t: { red: Red }) => t.red)).toEqual(["youtube"]);
    expect(respuesta.json().omitidas).toEqual([
      { red: "facebook", motivo: "Facebook solo programa hasta 29 días en adelante." },
    ]);
  });

  it("Facebook a 28 días se admite", async () => {
    const app = await montarPublicacion();
    await cambiarFecha(app, fechaRelativa(28));
    expect((await app.publicar(9, ["facebook"])).statusCode).toBe(202);
  });

  it("Instagram sin «publicar ahora» se omite", async () => {
    const app = await montarPublicacion();
    const respuesta = await app.publicar(9, ["instagram"]);
    expect(respuesta.statusCode).toBe(409);
    expect(omitidasDe(respuesta.json())[0]?.motivo).toContain("publicar ahora");
  });

  it("Instagram junto a otra red se omite aunque sea inmediato", async () => {
    const app = await montarPublicacion();
    const respuesta = await app.publicar(9, ["instagram", "youtube"], { inmediato: true });
    expect(respuesta.json().trabajos.map((t: { red: Red }) => t.red)).toEqual(["youtube"]);
    expect(respuesta.json().omitidas[0].red).toBe("instagram");
  });

  it("Instagram solo e inmediato se admite hasta 24 h después de la fecha", async () => {
    const app = await montarPublicacion();
    app.avanzar(HASTA_EP9 + DIA);
    expect((await app.publicar(9, ["instagram"], { inmediato: true })).statusCode).toBe(202);
  });

  it("Instagram con más de 24 h de atraso se omite", async () => {
    const app = await montarPublicacion();
    app.avanzar(HASTA_EP9 + DIA + MINUTO);
    const respuesta = await app.publicar(9, ["instagram"], { inmediato: true });
    expect(respuesta.statusCode).toBe(409);
    expect(omitidasDe(respuesta.json())[0]?.motivo).toContain("24 horas");
  });

  it("sin credenciales la red se omite y no se encola", async () => {
    const { publicadores } = publicadoresEspia(undefined, () => ["VARIABLE_X"]);
    const app = await montarPublicacion({ publicadores });
    const respuesta = await app.publicar(9, ["youtube"]);
    expect(respuesta.statusCode).toBe(409);
    expect(omitidasDe(respuesta.json())[0]?.motivo).toBe("Faltan variables: VARIABLE_X");
  });
});

describe("aprobación vigente", () => {
  async function esperarInvalida(
    app: Montaje,
    respuesta: Awaited<ReturnType<Montaje["publicar"]>>,
  ) {
    expect(respuesta.statusCode).toBe(409);
    expect(codigoDe(respuesta)).toBe("aprobacion_invalida");
    expect(await app.trabajos()).toEqual([]);
  }

  it("un video modificado en disco la invalida", async () => {
    const app = await montarPublicacion();
    const { huellaActual, video } = await app.vista(9);
    await app.raiz.escribir(video, "otro contenido");
    await esperarInvalida(app, await app.publicar(9, ["youtube"], { huella: huellaActual }));
  });

  it("se recalcula sin caché: también si el archivo conserva tamaño y fecha", async () => {
    const app = await montarPublicacion({
      envolverMedios: (medios) => ({
        ...medios,
        info: async (ruta) => {
          const info = await medios.info(ruta);
          return info && { ...info, mtimeNs: "1", tamano: 1 };
        },
      }),
    });
    const { huellaActual, video } = await app.vista(9);
    await app.raiz.escribir(video, "otro contenido");
    await esperarInvalida(app, await app.publicar(9, ["youtube"], { huella: huellaActual }));
  });

  it("una huella distinta de la actual se rechaza", async () => {
    const app = await montarPublicacion();
    await esperarInvalida(app, await app.publicar(9, ["youtube"], { huella: "f".repeat(64) }));
  });

  it("un episodio sin aprobar se rechaza", async () => {
    const app = await montarPublicacion();
    await esperarInvalida(app, await app.publicar(10, ["youtube"]));
  });

  it("un video borrado la invalida", async () => {
    const app = await montarPublicacion();
    const { huellaActual, video } = await app.vista(9);
    await rm(`${app.raiz.raiz}/${video}`);
    await esperarInvalida(app, await app.publicar(9, ["youtube"], { huella: huellaActual }));
  });
});

describe("doble envío", () => {
  it("10 peticiones simultáneas con claves distintas = 1 trabajo", async () => {
    const app = await montarPublicacion();
    const huella = (await app.vista(9)).huellaActual;
    const respuestas = await Promise.all(
      Array.from({ length: 10 }, () => app.publicar(9, ["youtube"], { huella })),
    );
    expect(respuestas.map((r) => r.statusCode).toSorted()).toEqual([202, ...Array(9).fill(409)]);
    expect(await app.trabajos()).toHaveLength(1);
  });

  it("10 peticiones simultáneas con la misma clave = 1 trabajo, el mismo para todas", async () => {
    const app = await montarPublicacion();
    const huella = (await app.vista(9)).huellaActual;
    const clave = randomUUID();
    const respuestas = await Promise.all(
      Array.from({ length: 10 }, () => app.publicar(9, ["youtube"], { huella, clave })),
    );
    expect(respuestas.map((r) => r.statusCode)).toEqual(Array(10).fill(202));
    expect(new Set(respuestas.map((r) => r.json().trabajos[0].id)).size).toBe(1);
    expect(await app.trabajos()).toHaveLength(1);
  });

  it("la misma clave devuelve los mismos trabajos, también después de ejecutarlos", async () => {
    const app = await montarPublicacion();
    const huella = (await app.vista(9)).huellaActual;
    const clave = randomUUID();
    const primera = await app.publicar(9, ["youtube", "tiktok"], { huella, clave });
    await app.atender();
    // El orden de las redes no cambia el cuerpo.
    const segunda = await app.publicar(9, ["tiktok", "youtube"], { huella, clave });
    expect(segunda.statusCode).toBe(202);
    const ids = (r: typeof primera) => r.json().trabajos.map((t: { id: string }) => t.id);
    expect(ids(segunda)).toEqual(ids(primera));
    expect(await app.trabajos()).toHaveLength(2);
  });

  it("la misma clave con otro cuerpo u otro episodio es 409 idempotencia", async () => {
    const app = await montarPublicacion();
    await app.aprobar(10);
    const clave = randomUUID();
    await app.publicar(9, ["youtube"], { clave });
    for (const respuesta of [
      await app.publicar(9, ["tiktok"], { clave }),
      await app.publicar(9, ["youtube"], { clave, inmediato: true }),
      await app.publicar(10, ["youtube"], { clave }),
    ]) {
      expect(respuesta.statusCode).toBe(409);
      expect(codigoDe(respuesta)).toBe("idempotencia");
    }
    expect(await app.trabajos()).toHaveLength(1);
  });

  it("una red ya subida (estado o idRemoto) se omite", async () => {
    const app = await montarPublicacion();
    await app.publicar(9, ["youtube", "tiktok"]);
    await app.atender();
    const vista = await app.vista(9);
    expect(vista.redes.youtube.estado).toBe("programado");
    expect(vista.redes.tiktok.estado).toBe("aprobado");
    expect(vista.redes.tiktok.estadoVisible).toBe("en_buzon");
    const respuesta = await app.publicar(9, ["youtube", "tiktok"]);
    expect(respuesta.statusCode).toBe(409);
    expect(omitidasDe(respuesta.json()).map((o) => o.red)).toEqual(["youtube", "tiktok"]);
  });

  it("el índice único también lo impide", async () => {
    const app = await montarPublicacion();
    await app.publicar(9, ["youtube"]);
    const [trabajo] = await app.trabajos();
    await expect(
      app.crearTrabajo({ ...(trabajo as NonNullable<typeof trabajo>), id: "x", peticionId: "y" }),
    ).rejects.toMatchObject({ codigo: "bloqueado" });
  });
});

describe("éxito parcial", () => {
  it("YouTube bien y Facebook mal dejan estados independientes y reintentables", async () => {
    const app = await montarPublicacion({ env: { VP_SIMULADOR_GUION: '{"facebook":"fallo"}' } });
    await app.publicar(9, ["youtube", "facebook"]);
    await app.atender();
    const vista = await app.vista(9);
    expect(vista.redes.youtube).toMatchObject({ estado: "programado", ultimoError: null });
    expect(vista.redes.facebook).toMatchObject({
      estado: "aprobado",
      idRemoto: null,
      ultimoError: "Fallo simulado antes de subir.",
      estadoVisible: "fallo",
    });
    expect((await app.trabajos()).map((t) => [t.red, t.estado])).toEqual([
      ["youtube", "exito"],
      ["facebook", "fallido"],
    ]);
    expect((await app.publicar(9, ["facebook"])).statusCode).toBe(202);
  });

  it("incierto bloquea hasta restablecer", async () => {
    const app = await montarPublicacion({ env: { VP_SIMULADOR_GUION: '{"youtube":"incierto"}' } });
    await app.publicar(9, ["youtube"]);
    await app.atender();
    const { youtube } = (await app.vista(9)).redes;
    expect(youtube.estado).toBe("error");
    expect(youtube.estadoVisible).toBe("revisar");
    expect(youtube.ultimoError).toContain("Revisa la plataforma antes de reintentar.");
    expect((await app.publicar(9, ["youtube"])).statusCode).toBe(409);

    const url = `/api/episodios/${app.idDe(9)}/redes/youtube/restablecer`;
    expect((await app.pedir("POST", url, { cuerpo: { confirmado: true } })).statusCode).toBe(200);
    expect((await app.publicar(9, ["youtube"])).statusCode).toBe(202);
    const porCiclo = (await app.trabajos()).toSorted((a, b) => a.ciclo - b.ciclo);
    expect(porCiclo.map((t) => [t.ciclo, t.estado])).toEqual([
      [1, "descartado"],
      [2, "pendiente"],
    ]);
  });
});

describe("candado de convivencia (D2)", () => {
  async function enV1(app: Montaje, cambios: { estado?: EstadoRed; idRemoto?: string }) {
    const item = app.raiz.cola.items[8];
    if (!item) throw new Error("Falta el episodio 9 en la cola sintética.");
    Object.assign(item.redes.youtube, cambios);
    await app.raiz.guardarCola();
  }

  it.each([
    [{ estado: "programado" }],
    [{ estado: "publicado" }],
    [{ estado: "error" }],
    [{ estado: "aprobado", idRemoto: "algo-en-v1" }],
  ] as const)("v1 con %j rechaza esa red y no otras", async (cambios) => {
    const app = await montarPublicacion();
    await enV1(app, cambios);
    const sola = await app.publicar(9, ["youtube"]);
    expect(sola.statusCode).toBe(409);
    expect(omitidasDe(sola.json())[0]?.motivo).toContain("v1");
    const otra = await app.publicar(9, ["youtube", "tiktok"]);
    expect(otra.json().trabajos.map((t: { red: Red }) => t.red)).toEqual(["tiktok"]);
  });

  it("v1 en borrador o aprobado sin id no bloquea", async () => {
    const app = await montarPublicacion();
    await enV1(app, { estado: "aprobado" });
    expect((await app.publicar(9, ["youtube"])).statusCode).toBe(202);
  });

  it("reconoce el mismo video bajo otro id en v1", async () => {
    const app = await montarPublicacion();
    const item = app.raiz.cola.items[8];
    if (item) item.id = "ep09-otro-nombre";
    await enV1(app, { estado: "publicado" });
    expect((await app.publicar(9, ["youtube"])).statusCode).toBe(409);
  });

  it.each([
    ["con JSON roto", (app: Montaje) => writeFile(app.raiz.rutaCola, "{")],
    ["con otro formato", (app: Montaje) => writeFile(app.raiz.rutaCola, '{"version":2}')],
    ["ausente", (app: Montaje) => rm(app.raiz.rutaCola)],
  ])("cola.json %s rechaza", async (_caso, romper) => {
    const app = await montarPublicacion();
    await romper(app);
    const respuesta = await app.publicar(9, ["youtube"]);
    expect(respuesta.statusCode).toBe(409);
    expect(omitidasDe(respuesta.json())[0]?.motivo).toContain("cola.json");
    expect(await app.trabajos()).toEqual([]);
  });

  it("en modo independiente no bloquea ni con cola.json ilegible", async () => {
    const app = await montarPublicacion();
    await app.almacen.transaccion((tx) => tx.ajustes.guardar("modo", "independiente"));
    await enV1(app, { estado: "publicado" });
    expect((await app.publicar(9, ["youtube"])).statusCode).toBe(202);
    await rm(app.raiz.rutaCola);
    expect((await app.publicar(9, ["tiktok"])).statusCode).toBe(202);
  });
});

describe("simular", () => {
  const simular = (app: Montaje, cuerpo: object) =>
    app.pedir("POST", `/api/episodios/${app.idDe(9)}/simular`, { cuerpo });

  it.each(["desactivada", "simulador"])("funciona en modo %s sin encolar", async (modo) => {
    const app = await montarPublicacion({ env: { VP_PUBLICACION: modo } });
    const respuesta = await simular(app, { redes: ["youtube", "instagram"] });
    expect(respuesta.statusCode).toBe(200);
    const cuerpo = respuesta.json();
    expect(cuerpo.publicable).toBe(modo === "simulador");
    expect(Object.keys(cuerpo.redes)).toEqual(["youtube", "instagram"]);
    expect(cuerpo.rechazos).toContainEqual({
      red: "instagram",
      mensaje: "Instagram no programa por API: solo admite «publicar ahora».",
    });
    expect(respuesta.body).not.toContain(JSON.stringify(app.raiz.base).slice(1, -1));
    expect(await app.trabajos()).toEqual([]);
    expect(await app.eventos("simulacion")).toHaveLength(1);
  });

  const fallidos = (simulacion: { checks: { ok: boolean; texto: string }[] }) =>
    simulacion.checks.filter((check) => !check.ok).map((check) => check.texto);

  it("una red rechazada no figura como lista y las demás sí", async () => {
    const app = await montarPublicacion();
    const { redes } = (await simular(app, { redes: ["youtube", "instagram"] })).json();
    expect(redes.youtube.listo).toBe(true);
    expect(redes.instagram.listo).toBe(false);
    expect(fallidos(redes.instagram)).toEqual([
      "Instagram no programa por API: solo admite «publicar ahora».",
    ]);
  });

  it("el candado D2 y una red omitida dejan «no lista»", async () => {
    const app = await montarPublicacion();
    await app.publicar(9, ["tiktok"]);
    Object.assign(app.raiz.cola.items[8]?.redes.youtube ?? {}, { estado: "publicado" });
    await app.raiz.guardarCola();
    const cuerpo = (await simular(app, { redes: ["youtube", "tiktok"] })).json();
    expect(cuerpo.redes.youtube.listo).toBe(false);
    expect(fallidos(cuerpo.redes.youtube)).toEqual([
      "En la app v1 esa red ya está en la plataforma.",
    ]);
    expect(cuerpo.redes.tiktok.listo).toBe(false);
    expect(fallidos(cuerpo.redes.tiktok)).toEqual(["Ya hay una subida de esta red."]);
  });

  it("no repite el check cuando el motivo es la fecha", async () => {
    const app = await montarPublicacion();
    app.avanzar(HASTA_EP9);
    const { redes } = (await simular(app, { redes: ["youtube"] })).json();
    expect(fallidos(redes.youtube)).toEqual([
      "La fecha debe estar al menos 10 minutos en el futuro.",
    ]);
  });

  it("sin aprobación lo dice y no es publicable", async () => {
    const app = await crearAppPrueba({ env: { VP_PUBLICACION: "simulador" } });
    const respuesta = await app.pedir("POST", `/api/episodios/${app.idDe(10)}/simular`, {
      cuerpo: { redes: ["youtube"] },
    });
    expect(respuesta.json()).toMatchObject({ publicable: false, omitidas: [{ red: "youtube" }] });
    expect(respuesta.json().redes.youtube.listo).toBe(false);
  });
});

describe("GET /api/trabajos", () => {
  it("filtra los abiertos y no escribe en el contenido", async () => {
    const app = await montarPublicacion();
    const arbol = await app.raiz.huellaArbol();
    await app.publicar(9, ["youtube"]);
    await app.atender();
    await app.publicar(9, ["tiktok"]);
    const todos = (await app.pedir("GET", "/api/trabajos")).json().trabajos;
    const abiertos = (await app.pedir("GET", "/api/trabajos?abiertos=1")).json().trabajos;
    expect(todos).toHaveLength(2);
    expect(abiertos.map((t: { red: Red }) => t.red)).toEqual(["tiktok"]);
    expect(await app.raiz.huellaArbol()).toBe(arbol);
  });
});
