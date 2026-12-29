/** Paso 7: escáner de content-creator (carpeta sintética), y embudo. */
import { describe, expect, it } from "vitest";
import {
  crearEscaner,
  INTERVALO_ESCANER_MS,
  type ResultadoEscaneo,
} from "../../src/server/casos/escaner.ts";
import { calcularEmbudo } from "../../src/server/dominio/embudo.ts";
import { crearMediosDisco } from "../../src/server/medios/disco.ts";
import { crearAppPrueba } from "../apoyo/app.ts";
import { crearEpisodio } from "../apoyo/fabricas.ts";
import type { ItemV1, Raiz } from "../apoyo/raiz.ts";

/** Añade el episodio `n` a la cola sintética (con sus archivos), como si content-creator lo generara. */
async function agregarEpisodio(raiz: Raiz, n: number): Promise<ItemV1> {
  const base = structuredClone(raiz.cola.items[8] as ItemV1);
  const slug = `animal-${n}`;
  const id = `ep${String(n).padStart(2, "0")}-${slug}`;
  const item: ItemV1 = {
    ...base,
    id,
    episodio: n,
    video: `projects/${slug}/out/${slug}-v1.mp4`,
    videoSha256: `${String(n).padStart(2, "0")}`.repeat(32),
    portada: { archivo: `projects/publicacion/portadas/portada-${id}-1080x1920.png` },
  };
  for (const red of Object.keys(item.redes) as (keyof ItemV1["redes"])[]) {
    item.redes[red] = {
      ...item.redes[red],
      texto: `Texto nuevo ${n} para ${red}.`,
      idempotencyKey: `ep${n}-${red}-clave`,
      estado: "borrador",
      idRemoto: null,
      url: null,
      ultimoError: null,
    };
  }
  raiz.cola.items.push(item);
  await raiz.escribir(item.video, `video ficticio ${n}`);
  await raiz.escribir(item.portada.archivo, `portada ficticia ${n}`);
  await raiz.guardarCola();
  return item;
}

const buscar = async (t: Awaited<ReturnType<typeof crearAppPrueba>>) =>
  (await t.pedir("POST", "/api/escaner/buscar", { cuerpo: {} })).json<ResultadoEscaneo>();

describe("escáner de content-creator (solo lectura)", () => {
  it("nunca crea episodios: ni con tick ni con «Buscar ahora»; solo avisa los pendientes", async () => {
    const t = await crearAppPrueba({ importar: false, episodios: 10 });
    const medios = crearMediosDisco(t.raiz.raiz);
    let ahora = new Date("2030-01-10T18:00:00Z");
    const escaner = crearEscaner({
      raizContenido: t.raiz.raiz,
      almacen: t.almacen,
      medios,
      reloj: { ahora: () => ahora },
      entorno: {},
    });
    const antes = await t.raiz.huellaArbol();

    expect(await escaner.tick()).toBe(0);
    expect(escaner.ultimo()?.pendientes).toHaveLength(10);
    await agregarEpisodio(t.raiz, 11);
    ahora = new Date(ahora.getTime() + INTERVALO_ESCANER_MS + 1);
    expect(await escaner.tick()).toBe(0);
    expect(escaner.ultimo()?.pendientes).toHaveLength(11);

    const resultado = await buscar(t);
    expect(resultado).toMatchObject({ estado: "ok", nuevos: [], actualizados: [], conflictos: [] });
    expect(resultado.pendientes).toHaveLength(11);
    expect(await t.almacen.leer((tx) => tx.episodios.listar())).toEqual([]);
    expect(await t.almacen.leer((tx) => tx.entrantes.listar())).toEqual([]);
    expect(await t.eventos("importacion")).toHaveLength(0);
    expect(await t.raiz.huellaArbol()).not.toBe(antes); // solo por el episodio sintético añadido
  });

  it("un video nuevo en disco genera la alerta existente «versión nueva del video»", async () => {
    const t = await crearAppPrueba({ episodios: 10 });
    await buscar(t);
    const antes = (await t.pedir("GET", "/api/resumen")).json<{ alertas: { codigo: string }[] }>();
    expect(antes.alertas.some((a) => a.codigo === "version_nueva_video")).toBe(false);

    await t.raiz.escribir("projects/animal-10/out/animal-10-v2.mp4", "video ficticio 10 (v2)");
    const resultado = await buscar(t);
    expect(resultado.versionesNuevas).toContainEqual({ episodioId: "ep10-animal-10", version: 2 });
    const despues = (await t.pedir("GET", "/api/resumen")).json<{
      alertas: { codigo: string; episodioId?: string }[];
    }>();
    expect(
      despues.alertas.some(
        (a) => a.codigo === "version_nueva_video" && a.episodioId === "ep10-animal-10",
      ),
    ).toBe(true);
  });

  it("de projects/ no sale nada nuevo: solo `out/` cuenta como video sin episodio", async () => {
    const t = await crearAppPrueba({ importar: false, episodios: 3 });
    await t.raiz.escribir("out/050-nuevo/050-nuevo-v1.mp4", "x");
    const resultado = await buscar(t);
    expect(resultado.videosSinEpisodio).toEqual(["050-nuevo"]);
    expect(await t.almacen.leer((tx) => tx.episodios.listar())).toEqual([]);
  });

  it("nunca escribe en content-creator: mismo listado, contenido y fechas antes y después", async () => {
    const t = await crearAppPrueba({ episodios: 10 });
    const antes = await t.raiz.huellaArbol();
    await buscar(t);
    await buscar(t);
    await t.raiz.escribir("projects/animal-10/out/animal-10-v2.mp4", "x");
    const intermedia = await t.raiz.huellaArbol();
    await buscar(t);
    expect(intermedia).not.toBe(antes);
    expect(await t.raiz.huellaArbol()).toBe(intermedia);
  });

  it("sin cola explica que no encontró el origen; en modo independiente no lee nada", async () => {
    const t = await crearAppPrueba({ importar: false, episodios: 3 });
    const sin = await crearAppPrueba({ importar: false, episodios: 3 });
    await import("node:fs/promises").then((fs) => fs.rm(sin.raiz.rutaCola));
    expect(await buscar(sin)).toMatchObject({ estado: "sin_origen" });

    await t.almacen.transaccion((tx) => tx.ajustes.guardar("modo", "independiente"));
    expect(await buscar(t)).toMatchObject({ estado: "independiente", nuevos: [] });
    expect(await t.almacen.leer((tx) => tx.episodios.listar())).toEqual([]);
  });
});

describe("embudo", () => {
  it("cuenta lo que llegó al menos a cada etapa, por red y en total", () => {
    const episodios = [
      crearEpisodio({ numero: 1, todas: { estado: "borrador" } }),
      crearEpisodio({
        numero: 2,
        todas: { estado: "aprobado" },
        aprobacion: {
          por: "a",
          fecha: "2030-01-01T00:00:00Z",
          huella: "f".repeat(64),
          textoDelSi: "sí",
        },
      }),
      crearEpisodio({ numero: 3, todas: { estado: "programado" } }),
      crearEpisodio({
        numero: 4,
        redes: { youtube: { estado: "publicado" }, tiktok: { estado: "publicado" } },
      }),
    ];
    const embudo = calcularEmbudo(episodios, new Set(["ep04-prueba:youtube"]));
    expect(embudo.episodios).toBe(4);
    expect(embudo.porRed.youtube).toEqual({
      importado: 4,
      aprobado: 3,
      programado: 2,
      publicado: 1,
      medido: 1,
    });
    expect(embudo.porRed.tiktok.medido).toBe(0);
    expect(embudo.porRed.tiktok.publicado).toBe(1);
    expect(embudo.total.importado).toBe(16);
  });

  it("la API lo devuelve con los conteos de la cola sintética", async () => {
    const t = await crearAppPrueba({ episodios: 10 });
    const { embudo } = (await t.pedir("GET", "/api/embudo")).json();
    expect(embudo.episodios).toBe(10);
    expect(embudo.total.importado).toBe(40);
    expect(embudo.total.medido).toBe(0);
    expect(embudo.total.publicado).toBe(2);
    expect(embudo.porRevisar).toBe(0);
  });

  it("los entrantes por revisar cuentan como la etapa inicial «Por revisar»", async () => {
    const t = await crearAppPrueba({ importar: false, episodios: 0 });
    const ahora = "2030-01-10T18:00:00.000Z";
    const entrante = (id: string, estado: "por_revisar" | "devuelto") => ({
      id,
      carpeta: id,
      numero: Number(id.slice(0, 3)),
      nombre: id.slice(4),
      video: `out/${id}/${id}-v1.mp4`,
      videoSha256: "a".repeat(64),
      portada: `out/${id}/portada-${id}-1080x1920.png`,
      portadaSha256: null,
      datos: {} as never,
      fechaPropuesta: ahora,
      estado,
      nota: null,
      confirmada: true,
      creadoEn: ahora,
      actualizadoEn: ahora,
      resueltoEn: null,
    });
    await t.almacen.transaccion(async (tx) => {
      await tx.entrantes.guardar(entrante("001-uno", "por_revisar"));
      await tx.entrantes.guardar(entrante("002-dos", "por_revisar"));
      await tx.entrantes.guardar(entrante("003-tres", "devuelto"));
    });
    const { embudo } = (await t.pedir("GET", "/api/embudo")).json();
    expect(embudo.porRevisar).toBe(2);
    expect(embudo.episodios).toBe(0);
  });
});
