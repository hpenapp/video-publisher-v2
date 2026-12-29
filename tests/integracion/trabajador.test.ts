/** Trabajador único: serie, revalidación, progreso, transacción y recuperación (plan §4.6). */
import { writeFile } from "node:fs/promises";
import { setTimeout as esperar } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import type { Red } from "../../src/compartido/redes.ts";
import { crearPublicadores } from "../../src/server/publicadores/indice.ts";
import type { Almacen } from "../../src/server/puertos/almacen.ts";
import { crearLectorEntorno } from "../../src/server/puertos/entorno.ts";
import { ErrorPublicacion } from "../../src/server/puertos/publicador.ts";
import type { OpcionesApp } from "../apoyo/app.ts";
import { AHORA } from "../apoyo/fabricas.ts";
import { crearPlataforma, SECRETOS } from "../apoyo/plataformas.ts";
import {
  type Conducta,
  exito,
  montarPublicacion,
  publicadoresEspia,
} from "../apoyo/publicacion.ts";

async function montar(conducta: Conducta = exito, extra: OpcionesApp = {}) {
  const espia = publicadoresEspia(conducta);
  const app = await montarPublicacion({ publicadores: espia.publicadores, ...extra });
  return { ...app, llamadas: espia.llamadas };
}

describe("en serie", () => {
  it("nunca ejecuta dos a la vez y respeta el orden", async () => {
    let activos = 0;
    let maximo = 0;
    const app = await montar(
      async (contexto, red) => {
        activos += 1;
        maximo = Math.max(maximo, activos);
        await esperar(20);
        activos -= 1;
        return exito(contexto, red);
      },
      { trabajador: { pausaMs: 5 } },
    );
    await app.publicar(9, ["youtube", "tiktok", "facebook"]);
    app.trabajador.iniciar();
    app.trabajador.iniciar();
    // Llamadas directas mientras el bucle corre: también esperan turno.
    await Promise.all([app.trabajador.procesarSiguiente(), app.trabajador.procesarSiguiente()]);
    while ((await app.trabajos()).some((t) => t.estado !== "exito")) await esperar(10);
    expect(maximo).toBe(1);
    expect(app.llamadas).toEqual(["youtube", "tiktok", "facebook"]);
  });

  it("al detenerse deja de reclamar, interrumpe lo colgado y lo deja por revisar", async () => {
    const app = await montar(async (contexto) => {
      await contexto.puntoSinRetorno("id-colgado");
      return new Promise((_, rechazar) => {
        contexto.senal.addEventListener("abort", () => rechazar(new Error("abortado")));
      });
    });
    await app.publicar(9, ["youtube", "tiktok"]);
    app.trabajador.iniciar();
    while (app.llamadas.length === 0) await esperar(5);
    await app.trabajador.detener(30);
    expect((await app.trabajos()).map((t) => t.estado)).toEqual(["incierto", "pendiente"]);
    expect(await app.trabajador.procesarSiguiente()).toBe(false);
    expect(app.llamadas).toEqual(["youtube"]);
  });
});

type Montaje = Awaited<ReturnType<typeof montar>>;

describe("revalida todo al reclamar, sin tocar la red", () => {
  const casos: [string, (app: Montaje) => unknown, string][] = [
    [
      "el video cambió en disco",
      async (app) => app.raiz.escribir((await app.vista(9)).video, "alterado"),
      "aprobación",
    ],
    [
      "la portada cambió en disco",
      async (app) => app.raiz.escribir((await app.vista(9)).portada as string, "alterada"),
      "aprobación",
    ],
    ["la fecha ya pasó", (app) => app.avanzar(20 * 86_400_000), "10 minutos"],
    [
      "v1 la subió entretanto",
      (app) => {
        Object.assign(app.raiz.cola.items[8]?.redes.youtube ?? {}, { estado: "publicado" });
        return app.raiz.guardarCola();
      },
      "v1",
    ],
    ["cola.json se rompió", (app) => writeFile(app.raiz.rutaCola, "{"), "cola.json"],
  ];

  it.each(casos)("si %s queda fallido", async (_caso, romper, motivo) => {
    const app = await montar();
    await app.publicar(9, ["youtube"]);
    await romper(app);
    await app.atender();
    const [trabajo] = await app.trabajos();
    expect(trabajo).toMatchObject({ estado: "fallido", puntoSinRetorno: false });
    expect(trabajo?.error).toContain(motivo);
    expect(app.llamadas).toEqual([]);
    const { youtube } = (await app.guardado(9)).redes;
    expect(youtube).toMatchObject({ estado: "aprobado", idRemoto: null });
    expect(youtube.ultimoError).toContain(motivo);
    expect(await app.eventos("subida-iniciada")).toEqual([]);
  });

  it("recalcula sin caché: bytes distintos con el mismo tamaño y fecha", async () => {
    const app = await montar(exito, {
      envolverMedios: (medios) => ({
        ...medios,
        info: async (ruta) => {
          const info = await medios.info(ruta);
          return info && { ...info, mtimeNs: "1", tamano: 16 };
        },
      }),
    });
    expect((await app.publicar(9, ["youtube"])).statusCode).toBe(202);
    await app.raiz.escribir((await app.guardado(9)).video, "VIDEO ALTERADO 9");
    await app.atender();
    const [trabajo] = await app.trabajos();
    expect(trabajo).toMatchObject({ estado: "fallido", puntoSinRetorno: false });
    expect(trabajo?.error).toContain("aprobación");
    expect(app.llamadas).toEqual([]);
  });

  it("si faltan credenciales queda fallido", async () => {
    let faltan: string[] = [];
    const espia = publicadoresEspia(exito, () => faltan);
    const app = await montarPublicacion({ publicadores: espia.publicadores });
    await app.publicar(9, ["youtube"]);
    faltan = ["VARIABLE_X"];
    await app.atender();
    expect((await app.trabajos())[0]?.error).toBe("Faltan variables: VARIABLE_X");
    expect(espia.llamadas).toEqual([]);
  });
});

describe("persistencia", () => {
  it("guarda el progreso como máximo una vez por segundo", async () => {
    let ahora = 0;
    const vistos: number[] = [];
    let leer = async () => 0;
    const app = await montar(
      async (contexto, red) => {
        for (const [momento, bytes] of [
          [0, 1],
          [500, 2],
          [999, 3],
          [1000, 4],
          [1500, 5],
        ] as const) {
          ahora = momento;
          contexto.progreso(bytes, contexto.medio.tamano);
          vistos.push(await leer());
        }
        return exito(contexto, red);
      },
      { trabajador: { cronometro: () => ahora } },
    );
    leer = async () => (await app.trabajos())[0]?.bytesEnviados ?? -1;
    await app.publicar(9, ["youtube"]);
    await app.atender();
    expect(vistos).toEqual([1, 1, 1, 4, 4]);
    const [trabajo] = await app.trabajos();
    expect(trabajo?.bytesEnviados).toBe(5);
    expect(trabajo?.bytesTotal).toBe("video ficticio 9".length);
  });

  it("el punto sin retorno está en la base cuando la promesa resuelve", async () => {
    let enBase: unknown = null;
    let leer = async (): Promise<unknown> => null;
    const app = await montar(async (contexto) => {
      await contexto.puntoSinRetorno("remoto-1");
      enBase = await leer();
      return { estado: "programado", idRemoto: "remoto-1", url: null, nota: null };
    });
    leer = async () => (await app.trabajos())[0];
    await app.publicar(9, ["youtube"]);
    await app.atender();
    expect(enBase).toMatchObject({
      estado: "en_curso",
      puntoSinRetorno: true,
      idRemoto: "remoto-1",
    });
  });

  /** Interviene solo la transacción que persiste el punto sin retorno. */
  function alPersistirElPunto(
    antesDeEscribir: () => void,
    trasConfirmar: () => Promise<void>,
  ): (almacen: Almacen) => Almacen {
    return (almacen) => ({
      ...almacen,
      async transaccion(fn) {
        let esElPunto = false;
        const valor = await almacen.transaccion((tx) =>
          fn({
            ...tx,
            trabajos: {
              ...tx.trabajos,
              actualizar: async (id, cambios) => {
                if (cambios.puntoSinRetorno) {
                  esElPunto = true;
                  antesDeEscribir();
                }
                return tx.trabajos.actualizar(id, cambios);
              },
            },
          }),
        );
        if (esElPunto) await trasConfirmar();
        return valor;
      },
    });
  }

  it("`puntoSinRetorno` no resuelve hasta que termina su transacción", async () => {
    let confirmada = false;
    let alResolver: boolean | null = null;
    const app = await montar(
      async (contexto) => {
        await contexto.puntoSinRetorno("remoto-1");
        alResolver = confirmada;
        return { estado: "programado", idRemoto: "remoto-1", url: null, nota: null };
      },
      {
        envolver: alPersistirElPunto(
          () => {},
          async () => {
            await esperar(50);
            confirmada = true;
          },
        ),
      },
    );
    await app.publicar(9, ["youtube"]);
    await app.atender();
    expect(alResolver).toBe(true);
  });

  it("si la transacción del punto falla, la petición irreversible no sale", async () => {
    const plataforma = await crearPlataforma();
    try {
      const app = await montarPublicacion({
        publicadores: crearPublicadores({
          modo: "real",
          lector: crearLectorEntorno(SECRETOS),
          reloj: { ahora: () => AHORA },
          destinos: plataforma.destinos,
        }),
        envolver: alPersistirElPunto(
          () => {
            throw new Error("sin disco");
          },
          async () => {},
        ),
      });
      await app.publicar(9, ["youtube"]);
      await app.atender();
      expect(plataforma.pasos()).toEqual(["youtube:token", "youtube:inicio"]);
      expect((await app.trabajos())[0]).toMatchObject({
        estado: "fallido",
        puntoSinRetorno: false,
        error: "sin disco",
      });
      expect((await app.guardado(9)).redes.youtube).toMatchObject({
        estado: "aprobado",
        idRemoto: null,
      });
    } finally {
      await plataforma.cerrar();
    }
  });

  it("entrega el medio completo y por rangos", async () => {
    const leidos: string[] = [];
    const app = await montar(async (contexto, red) => {
      for (const flujo of [contexto.medio.abrir(), contexto.medio.abrir(2, 4)]) {
        const trozos: Buffer[] = [];
        for await (const trozo of flujo) trozos.push(trozo as Buffer);
        leidos.push(Buffer.concat(trozos).toString());
      }
      return exito(contexto, red);
    });
    await app.publicar(9, ["youtube"]);
    await app.atender();
    expect(leidos).toEqual(["video ficticio 9", "deo"]);
  });

  it("trabajo, publicación y bitácora cambian en la misma transacción", async () => {
    let romper = false;
    const app = await montar(exito, {
      envolver: (almacen: Almacen): Almacen => ({
        ...almacen,
        transaccion: (fn) =>
          almacen.transaccion((tx) =>
            fn({
              ...tx,
              bitacora: {
                ...tx.bitacora,
                agregar: async (evento) => {
                  if (romper && evento.evento === "subida-terminada") throw new Error("sin disco");
                  return tx.bitacora.agregar(evento);
                },
              },
            }),
          ),
      }),
    });
    await app.publicar(9, ["youtube"]);
    romper = true;
    await expect(app.trabajador.procesarSiguiente()).rejects.toThrow("sin disco");
    expect((await app.trabajos())[0]).toMatchObject({ estado: "en_curso", terminadoEn: null });
    expect((await app.guardado(9)).redes.youtube).toMatchObject({
      estado: "aprobado",
      idRemoto: null,
    });
  });

  it("oculta secretos y rutas en error, publicación y bitácora", async () => {
    const secreto = "token-muy-secreto-123";
    const app = await montar(
      async () => {
        throw new ErrorPublicacion("seguro", `fallo ${secreto} en C:\\Users\\alguien\\video.mp4`);
      },
      { env: { META_PAGE_ACCESS_TOKEN: secreto } },
    );
    await app.publicar(9, ["youtube"]);
    await app.atender();
    const todo = JSON.stringify([
      await app.trabajos(),
      await app.guardado(9),
      await app.eventos("subida-terminada"),
    ]);
    expect(todo).not.toContain(secreto);
    expect(todo).not.toContain("alguien");
    expect((await app.trabajos())[0]?.error).toBe("fallo *** en [ruta]");
  });

  it("también oculta la nota de un éxito", async () => {
    const secreto = "token-muy-secreto-123";
    const app = await montar(
      async (contexto) => {
        await contexto.puntoSinRetorno("a");
        return { estado: "programado", idRemoto: "a", url: null, nota: `ver ${secreto}` };
      },
      { env: { META_PAGE_ACCESS_TOKEN: secreto } },
    );
    await app.publicar(9, ["youtube"]);
    await app.atender();
    expect((await app.guardado(9)).redes.youtube.nota).toBe("ver ***");
  });

  it.each([
    ["un error cualquiera antes del punto", false, new Error("x"), "fallido"],
    ["un error cualquiera después del punto", true, new Error("x"), "incierto"],
    ["uno seguro después del punto", true, new ErrorPublicacion("seguro", "x"), "fallido"],
  ])("%s → %s", async (_caso, alcanzar, error, estado) => {
    const app = await montar(async (contexto) => {
      if (alcanzar) await contexto.puntoSinRetorno("r");
      throw error;
    });
    await app.publicar(9, ["youtube"]);
    await app.atender();
    expect((await app.trabajos())[0]?.estado).toBe(estado);
    expect((await app.guardado(9)).redes.youtube).toMatchObject(
      estado === "incierto"
        ? { estado: "error", idRemoto: "r" }
        : { estado: "aprobado", idRemoto: null },
    );
  });
});

describe("recuperación al arrancar (D3)", () => {
  it("clasifica lo que quedó a medias sin llamar a ningún publicador", async () => {
    const app = await montar();
    await app.publicar(9, ["youtube", "tiktok", "facebook"]);
    await app.almacen.transaccion(async (tx) => {
      const primero = await tx.trabajos.reclamarSiguiente("2030-01-10T18:00:00Z");
      await tx.trabajos.actualizar(primero?.id ?? "", { puntoSinRetorno: true, idRemoto: "r-1" });
      await tx.trabajos.reclamarSiguiente("2030-01-10T18:00:01Z");
    });

    expect(await app.trabajador.recuperar()).toBe(3);
    expect((await app.trabajos()).map((t) => [t.red, t.estado, t.error])).toEqual([
      ["youtube", "incierto", "La subida se interrumpió."],
      ["tiktok", "fallido", "Interrumpido antes de subir."],
      ["facebook", "fallido", "Interrumpido antes de subir."],
    ]);
    const { redes } = await app.guardado(9);
    expect(redes.youtube).toMatchObject({
      estado: "error",
      idRemoto: "r-1",
      ultimoError: "La subida se interrumpió. Revisa la plataforma antes de reintentar.",
    });
    for (const red of ["tiktok", "facebook"] satisfies Red[]) {
      expect(redes[red]).toMatchObject({
        estado: "aprobado",
        ultimoError: "Interrumpido antes de subir.",
      });
    }
    expect(await app.eventos("subida-interrumpida")).toHaveLength(3);
    expect(app.llamadas).toEqual([]);
    expect(await app.trabajador.recuperar()).toBe(0);
    expect(await app.trabajador.procesarSiguiente()).toBe(false);
  });
});
