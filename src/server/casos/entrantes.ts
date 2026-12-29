/**
 * Bandeja «Por revisar»: las carpetas confirmadas de `out/` esperan aquí hasta que el usuario las
 * acepta (nace el borrador) o las devuelve con una nota. Un entrante no es un episodio.
 */
import { instante } from "../../compartido/fechas.ts";
import { claveIdempotencia, REDES, type Red } from "../../compartido/redes.ts";
import type { Episodio, Publicacion } from "../../compartido/tipos.ts";
import { ErrorDominio } from "../dominio/errores.ts";
import {
  type Almacen,
  type DatosEntrante,
  type Entrante,
  leerModo,
  type Tx,
} from "../puertos/almacen.ts";
import { type AlmacenMedios, esRutaDeMedio } from "../puertos/medios.ts";
import type { Reloj } from "../puertos/reloj.ts";

export const ACTOR_REVISION = "revision";

export interface DependenciasEntrantes {
  almacen: Almacen;
  medios: AlmacenMedios;
  /** SHA-256 del archivo tal como está ahora; `null` si no existe. */
  hash: (ruta: string) => Promise<string | null>;
  reloj: Reloj;
  /** Para registrar errores inesperados del lote sin mostrarlos al usuario. */
  alFallar?: (error: unknown) => void;
}

/** Lo que ve la interfaz: sin rutas de disco. */
export interface EntranteVista {
  id: string;
  carpeta: string;
  numero: number;
  nombre: string;
  estado: Entrante["estado"];
  nota: string | null;
  fechaPropuesta: string;
  videoSha256: string;
  /** La de la portada que hay ahora en disco; `null` si no existe. */
  portadaSha256: string | null;
  madeForKids: boolean;
  aiDisclosure: boolean;
  redes: Record<Red, { titulo: string | null; texto: string; hashtags: string[] }>;
  medios: { video: boolean; portada: boolean };
  actualizadoEn: string;
}

export interface ListaEntrantes {
  porRevisar: EntranteVista[];
  devueltos: EntranteVista[];
}

export interface ResultadoAceptar {
  episodioId: string;
}

export interface ResultadoLote {
  aceptados: string[];
  errores: { id: string; motivo: string }[];
}

export const noExisteEntrante = () => new ErrorDominio("no_encontrado", "No existe ese entrante.");

/** Mismo contenido que se creaba directo desde la lista: borrador con los textos de la carpeta. */
export function armarEpisodio(e: Entrante, fechaHora: string): Episodio {
  const redes = Object.fromEntries(
    REDES.map((red) => {
      const { titulo, texto, hashtags } = e.datos.redes[red];
      const publicacion: Publicacion = {
        red,
        titulo,
        texto,
        hashtags,
        fechaHora: null,
        estado: "borrador",
        idempotencyKey: claveIdempotencia(e.numero, red, e.videoSha256),
        ciclo: 1,
        idRemoto: null,
        url: null,
        ultimoError: null,
        nota: null,
      };
      return [red, publicacion];
    }),
  ) as Record<Red, Publicacion>;
  return {
    id: e.id,
    numero: e.numero,
    version: 1,
    video: e.video,
    videoSha256: e.videoSha256,
    portada: e.portada,
    fechaHora,
    madeForKids: e.datos.madeForKids,
    aiDisclosure: e.datos.aiDisclosure,
    aprobacion: null,
    redes,
  };
}

export function datosDe(origen: DatosEntrante): DatosEntrante {
  return {
    fechaHora: origen.fechaHora,
    madeForKids: origen.madeForKids,
    aiDisclosure: origen.aiDisclosure,
    redes: Object.fromEntries(
      REDES.map((red) => {
        const { titulo, texto, hashtags } = origen.redes[red];
        return [red, { titulo, texto, hashtags: [...hashtags] }];
      }),
    ) as DatosEntrante["redes"],
  };
}

async function exigirPorRevisar(tx: Tx, id: string): Promise<Entrante> {
  const entrante = await tx.entrantes.obtener(id);
  if (!entrante) throw noExisteEntrante();
  if (entrante.estado !== "por_revisar") {
    throw new ErrorDominio(
      "bloqueado",
      entrante.estado === "aceptado"
        ? "Ese episodio ya se aceptó."
        : "Ese episodio ya se devolvió: espera a que llegue una versión nueva.",
    );
  }
  return entrante;
}

export function crearCasosEntrantes(deps: DependenciasEntrantes) {
  const { almacen, medios, hash, reloj } = deps;

  async function existe(ruta: string): Promise<boolean> {
    if (!esRutaDeMedio(ruta)) return false;
    try {
      return (await medios.info(ruta)) !== null;
    } catch {
      return false;
    }
  }

  /** Para mostrar: una portada ilegible cuenta como sin huella y no tumba la bandeja. */
  async function hashDePortada(ruta: string): Promise<string | null> {
    try {
      return await hash(ruta);
    } catch {
      return null;
    }
  }

  async function vistaDe(e: Entrante): Promise<EntranteVista> {
    // En serie a propósito (HDD).
    const video = await existe(e.video);
    const portada = await existe(e.portada);
    const portadaSha256 = portada ? await hashDePortada(e.portada) : null;
    return {
      id: e.id,
      carpeta: e.carpeta,
      numero: e.numero,
      nombre: e.nombre,
      estado: e.estado,
      nota: e.nota,
      fechaPropuesta: e.fechaPropuesta,
      videoSha256: e.videoSha256,
      portadaSha256,
      madeForKids: e.datos.madeForKids,
      aiDisclosure: e.datos.aiDisclosure,
      redes: e.datos.redes,
      medios: { video, portada },
      actualizadoEn: e.actualizadoEn,
    };
  }

  async function listar(): Promise<ListaEntrantes> {
    const todos = await almacen.leer((tx) => tx.entrantes.listar());
    const lista: ListaEntrantes = { porRevisar: [], devueltos: [] };
    for (const e of todos) {
      if (e.estado === "aceptado") continue;
      (e.estado === "por_revisar" ? lista.porRevisar : lista.devueltos).push(await vistaDe(e));
    }
    return lista;
  }

  async function aceptar(
    id: string,
    { fechaHora }: { fechaHora: string },
  ): Promise<ResultadoAceptar> {
    const previo = await almacen.leer((tx) => exigirPorRevisar(tx, id));
    if (instante(fechaHora) < reloj.ahora().getTime()) {
      throw new ErrorDominio("datos_invalidos", "La fecha ya pasó: elige una posterior.");
    }
    // Fuera de la transacción (HDD): el video sigue siendo el que se revisó.
    const actual = await hash(previo.video);
    if (actual === null) {
      throw new ErrorDominio("no_encontrado", "Falta el video: sincroniza la lista.");
    }
    if (actual !== previo.videoSha256) {
      throw new ErrorDominio(
        "bloqueado",
        "El video cambió desde que entró a la bandeja: sincroniza la lista para revisarlo de nuevo.",
      );
    }
    if (previo.portadaSha256 !== null && (await hash(previo.portada)) !== previo.portadaSha256) {
      throw new ErrorDominio(
        "bloqueado",
        "La portada cambió desde que entró a la bandeja: sincroniza la lista para revisarlo de nuevo.",
      );
    }
    return almacen.transaccion(async (tx) => {
      const entrante = await exigirPorRevisar(tx, id);
      if (
        entrante.videoSha256 !== previo.videoSha256 ||
        entrante.portada !== previo.portada ||
        entrante.portadaSha256 !== previo.portadaSha256
      ) {
        throw new ErrorDominio("bloqueado", "El entrante cambió: vuelve a abrirlo.");
      }
      if ((await leerModo(tx)) !== "independiente") {
        throw new ErrorDominio(
          "bloqueado",
          "En convivencia no se crean episodios desde out/: primero haz el corte (npm run corte).",
        );
      }
      const existentes = await tx.episodios.listar();
      const mismoNumero = existentes.find((e) => e.numero === entrante.numero);
      if (mismoNumero) {
        throw new ErrorDominio(
          "bloqueado",
          `El número ${entrante.numero} ya lo usa ${mismoNumero.id}.`,
        );
      }
      const mismoVideo = existentes.find(
        (e) => e.videoSha256 === entrante.videoSha256 || e.video === entrante.video,
      );
      if (mismoVideo) {
        throw new ErrorDominio("bloqueado", `Es el mismo video que ya tiene ${mismoVideo.id}.`);
      }
      const ts = reloj.ahora().toISOString();
      const episodio = armarEpisodio(entrante, fechaHora);
      await tx.episodios.insertar(episodio);
      await tx.entrantes.guardar({
        ...entrante,
        estado: "aceptado",
        actualizadoEn: ts,
        resueltoEn: ts,
      });
      await tx.bitacora.agregar({
        ts,
        evento: "creacion",
        origen: "v2",
        episodioId: episodio.id,
        actor: ACTOR_REVISION,
        datos: { video: episodio.video },
      });
      return { episodioId: episodio.id };
    });
  }

  async function devolver(id: string, { nota }: { nota: string }): Promise<EntranteVista> {
    const limpia = nota.trim();
    if (limpia === "") throw new ErrorDominio("datos_invalidos", "La nota es obligatoria.");
    const devuelto = await almacen.transaccion(async (tx) => {
      const entrante = await exigirPorRevisar(tx, id);
      const ts = reloj.ahora().toISOString();
      const nuevo: Entrante = {
        ...entrante,
        estado: "devuelto",
        nota: limpia,
        actualizadoEn: ts,
        resueltoEn: ts,
      };
      await tx.entrantes.guardar(nuevo);
      await tx.bitacora.agregar({
        ts,
        evento: "devolucion",
        origen: "v2",
        actor: ACTOR_REVISION,
        datos: { entrante: entrante.id, carpeta: entrante.carpeta, nota: limpia },
      });
      return nuevo;
    });
    return vistaDe(devuelto);
  }

  /** Cada uno por separado: lo que falla no impide aceptar lo demás. */
  async function aceptarLote(ids: readonly string[]): Promise<ResultadoLote> {
    const resultado: ResultadoLote = { aceptados: [], errores: [] };
    for (const id of new Set(ids)) {
      try {
        const entrante = await almacen.leer((tx) => exigirPorRevisar(tx, id));
        await aceptar(id, { fechaHora: entrante.fechaPropuesta });
        resultado.aceptados.push(id);
      } catch (error) {
        if (error instanceof ErrorDominio) {
          resultado.errores.push({ id, motivo: error.message });
        } else {
          deps.alFallar?.(error);
          resultado.errores.push({ id, motivo: "Ocurrió un error inesperado al aceptarlo." });
        }
      }
    }
    return resultado;
  }

  /** Para las rutas de medios: la ruta del archivo de un entrante. */
  async function rutaDeMedio(id: string, que: "video" | "portada"): Promise<string> {
    const entrante = await almacen.leer((tx) => tx.entrantes.obtener(id));
    if (!entrante) throw noExisteEntrante();
    return entrante[que];
  }

  return { listar, aceptar, devolver, aceptarLote, rutaDeMedio };
}

export type CasosEntrantes = ReturnType<typeof crearCasosEntrantes>;
