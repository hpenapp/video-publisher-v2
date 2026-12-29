/**
 * Escáner de la fábrica: mira `content-creator` (SOLO LECTURA) cada minuto o al pulsar «Buscar ahora»
 * y alimenta el embudo y las alertas («video listo sin programar», versión nueva, N sin importar).
 *
 * DECISIÓN DE LA UNIÓN: el escáner NUNCA crea ni cambia episodios. La bandeja «Por revisar»
 * (carpeta de `out/` con `Confirmado: sí` en `publicacion.md`) es el único camino por el que un
 * video de content-creator se vuelve episodio; traer la cola de v1 sigue siendo una acción manual
 * («Sincronizar desde v1» o `npm run importar -- --aplicar`). Del disco solo lee `out/` para lo
 * nuevo; `projects/` solo sirve para detectar versiones nuevas de episodios que ya existen.
 */
import { ErrorDominio } from "../dominio/errores.ts";
import { type Almacen, leerModo } from "../puertos/almacen.ts";
import { type AlmacenMedios, soloSalida } from "../puertos/medios.ts";
import type { Reloj } from "../puertos/reloj.ts";
import { ocultar } from "../seguridad/ocultar.ts";
import { sinRutas } from "../seguridad/sin-rutas.ts";
import {
  type CambioImportacion,
  type ConflictoImportacion,
  leerOrigen,
  planear,
} from "./importar-v1.ts";
import { carpetaDe, ultimasVersiones, versionNueva } from "./versiones-video.ts";

export const INTERVALO_ESCANER_MS = 60_000;

export interface ResultadoEscaneo {
  ts: string;
  estado: "ok" | "sin_origen" | "independiente" | "error";
  mensaje: string | null;
  /** Siempre vacío: el escáner no crea episodios (ver el comentario del archivo). */
  nuevos: string[];
  actualizados: CambioImportacion[];
  conflictos: ConflictoImportacion[];
  /** Carpetas de `out/` con video pero sin episodio ni entrante todavía. */
  videosSinEpisodio: string[];
  /** Episodios de la cola de v1 que aún no existen aquí (se traen a mano; el escáner no importa). */
  pendientes: string[];
  /** Episodios cuyo video tiene una versión más nueva en disco. */
  versionesNuevas: { episodioId: string; version: number }[];
}

export interface DependenciasEscaner {
  raizContenido: string;
  almacen: Almacen;
  medios: AlmacenMedios;
  reloj: Reloj;
  /** Solo para `ocultar()`. */
  entorno: Record<string, string | undefined>;
  avisar?: (mensaje: string) => void;
}

export function crearEscaner(deps: DependenciasEscaner) {
  const { raizContenido, almacen, medios, reloj, entorno, avisar = () => {} } = deps;
  const limpiar = (texto: string) => sinRutas(ocultar(texto, entorno));
  let ultimo: ResultadoEscaneo | null = null;
  let ultimoTick = Number.NEGATIVE_INFINITY;
  let enCurso: Promise<ResultadoEscaneo> | null = null;

  const vacio = (estado: ResultadoEscaneo["estado"], mensaje: string | null): ResultadoEscaneo => ({
    ts: reloj.ahora().toISOString(),
    estado,
    mensaje,
    nuevos: [],
    actualizados: [],
    conflictos: [],
    videosSinEpisodio: [],
    pendientes: [],
    versionesNuevas: [],
  });

  async function ejecutar(): Promise<ResultadoEscaneo> {
    if ((await almacen.leer(leerModo)) !== "convivencia") {
      return vacio("independiente", "Modo independiente: no se lee content-creator.");
    }
    let origen: Awaited<ReturnType<typeof leerOrigen>>;
    try {
      origen = await leerOrigen(raizContenido);
    } catch (error) {
      if (error instanceof ErrorDominio && error.codigo === "no_encontrado") {
        return vacio("sin_origen", "No se encontró la cola de content-creator.");
      }
      const mensaje = limpiar(error instanceof Error ? error.message : String(error));
      return vacio("error", mensaje);
    }

    // Solo se mira: planear no escribe nada.
    const plan = await almacen.leer((tx) => planear(origen, tx));
    const ts = reloj.ahora().toISOString();

    const todo = await medios.listar();
    const { videos } = soloSalida(todo);
    const { guardados, entrantes } = await almacen.leer(async (tx) => ({
      guardados: await tx.episodios.listar(),
      entrantes: await tx.entrantes.listar(),
    }));
    const usadas = new Set([
      ...guardados.map((e) => carpetaDe(e.video)),
      ...entrantes.map((e) => `out/${e.carpeta}`),
    ]);
    return {
      ts,
      estado: "ok",
      mensaje: null,
      nuevos: [],
      pendientes: plan.nuevos,
      actualizados: [],
      conflictos: [],
      videosSinEpisodio: [...ultimasVersiones(videos)]
        .filter(([carpeta]) => !usadas.has(carpeta))
        .map(([, v]) => v.slug),
      // Las versiones también se buscan en `projects/`, donde pueden seguir episodios viejos.
      versionesNuevas: guardados.flatMap((e) => {
        const nueva = versionNueva(e.video, ultimasVersiones(todo.videos));
        return nueva ? [{ episodioId: e.id, version: nueva.version }] : [];
      }),
    };
  }

  /** Escanea ya («Buscar ahora»). Dos llamadas a la vez comparten el mismo escaneo. */
  function escanear(): Promise<ResultadoEscaneo> {
    enCurso ??= ejecutar()
      .catch((error: Error) => {
        const mensaje = limpiar(error.message);
        avisar(`El escáner falló: ${mensaje}`);
        return vacio("error", mensaje);
      })
      .then((resultado) => {
        ultimo = resultado;
        return resultado;
      })
      .finally(() => {
        enCurso = null;
      });
    return enCurso;
  }

  /** Para el bucle del trabajador: como mucho una vez por minuto. Devuelve cuántos episodios trajo. */
  async function tick(senal?: AbortSignal): Promise<number> {
    const ahora = reloj.ahora().getTime();
    if (senal?.aborted || ahora - ultimoTick < INTERVALO_ESCANER_MS) return 0;
    ultimoTick = ahora;
    return (await escanear()).nuevos.length;
  }

  return {
    escanear,
    tick,
    ultimo: () => ultimo,
  };
}

export type Escaner = ReturnType<typeof crearEscaner>;
