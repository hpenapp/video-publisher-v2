/**
 * La lista de episodios sale de `out/<NNN-slug>/`: los confirmados nuevos entran a la bandeja «Por
 * revisar» y los de `projects/` se reenlazan si los archivos son idénticos. Solo lee
 * `CONTENT_CREATOR_ROOT`.
 */
import { diaCdmx, sumarDias } from "../../compartido/fechas.ts";
import type { Episodio } from "../../compartido/tipos.ts";
import { ErrorDominio } from "../dominio/errores.ts";
import { estaConfirmada, leerPublicable, type Publicable } from "../dominio/publicacion-md.ts";
import { type Almacen, type Entrante, leerModo } from "../puertos/almacen.ts";
import { type AlmacenMedios, carpetaNumerada } from "../puertos/medios.ts";
import type { Reloj } from "../puertos/reloj.ts";
import { datosDe } from "./entrantes.ts";
import { slugDeId } from "./episodios.ts";
import { portadaDeCarpeta } from "./versiones-video.ts";

export interface DependenciasLista {
  almacen: Almacen;
  medios: AlmacenMedios;
  /** SHA-256 del archivo tal como está ahora; `null` si no existe. */
  hash: (ruta: string) => Promise<string | null>;
  reloj: Reloj;
}

export interface Problema {
  /** Carpeta de `out/` o id de episodio. */
  donde: string;
  motivo: string;
}

export interface ResultadoSincronizar {
  /** Ids que entran a «Por revisar» (o entrarían, en vista previa): nuevos o reabiertos. */
  nuevos: string[];
  /** Ids que salen de «Por revisar» porque su carpeta ya no está confirmada o es inválida. */
  retirados: string[];
  /** Cuántos esperan revisión y cuántos devueltos esperan corrección, tras sincronizar. */
  porRevisar: number;
  devueltos: number;
  enCola: number;
  sinConfirmar: number;
  errores: Problema[];
  avisos: string[];
}

export interface ResultadoReenlazar {
  reenlazados: string[];
  problemas: Problema[];
  avisos: string[];
}

/** Los fallos de disco no llevan la ruta absoluta al informe. */
function motivoDe(error: unknown): string {
  if (error instanceof ErrorDominio) return error.message;
  const { code, syscall } = error as NodeJS.ErrnoException;
  if (typeof syscall === "string") return `No se pudo leer (${code}).`;
  throw error;
}

/** Los videos de cada carpeta de `out/`, de la versión más nueva a la más vieja. */
async function leerSalida(medios: AlmacenMedios) {
  const { videos, portadas } = await medios.listar();
  const porCarpeta = new Map<string, string[]>();
  for (const { ruta, slug } of videos.toReversed()) {
    if (!ruta.startsWith("out/")) continue;
    porCarpeta.set(slug, [...(porCarpeta.get(slug) ?? []), ruta]);
  }
  return {
    carpetas: await medios.carpetasSalida(),
    videosDe: (carpeta: string) => porCarpeta.get(carpeta) ?? [],
    portadas: new Set(portadas.map((p) => p.ruta)),
  };
}

interface Candidato {
  carpeta: string;
  numero: number;
  nombre: string;
  video: string;
  portada: string;
  datos: Publicable;
}

const idDe = ({ numero, nombre }: Pick<Candidato, "numero" | "nombre">) =>
  `ep${String(numero).padStart(2, "0")}-${slugDeId(nombre)}`;

const contar = (entrantes: Iterable<Entrante>) => {
  let porRevisar = 0;
  let devueltos = 0;
  for (const { estado } of entrantes) {
    if (estado === "por_revisar") porRevisar += 1;
    else if (estado === "devuelto") devueltos += 1;
  }
  return { porRevisar, devueltos };
};

const mismoContenido = (a: Entrante, b: Entrante) =>
  a.video === b.video &&
  a.videoSha256 === b.videoSha256 &&
  a.portada === b.portada &&
  a.portadaSha256 === b.portadaSha256 &&
  a.numero === b.numero &&
  a.nombre === b.nombre &&
  a.fechaPropuesta === b.fechaPropuesta &&
  JSON.stringify(a.datos) === JSON.stringify(b.datos);

/** Un cambio planeado de la bandeja; `previo` es lo que se vio al planear. */
type Cambio =
  | { tipo: "guardar"; entrante: Entrante; previo: Entrante | undefined; entra: boolean }
  | { tipo: "retirar"; previo: Entrante };

/**
 * Sin `aplicar` no escribe nada. Los confirmados nuevos entran a la bandeja «Por revisar»; nunca
 * se crea un episodio aquí ni se toca uno que ya exista.
 */
export async function sincronizarLista(
  deps: DependenciasLista,
  { aplicar }: { aplicar: boolean },
): Promise<ResultadoSincronizar> {
  const { almacen, medios, reloj } = deps;
  const resultado: ResultadoSincronizar = {
    nuevos: [],
    retirados: [],
    porRevisar: 0,
    devueltos: 0,
    enCola: 0,
    sinConfirmar: 0,
    errores: [],
    avisos: [],
  };
  const { modo, existentes, entrantes } = await almacen.leer(async (tx) => ({
    modo: await leerModo(tx),
    existentes: await tx.episodios.listar(),
    entrantes: await tx.entrantes.listar(),
  }));
  Object.assign(resultado, contar(entrantes));
  if (modo !== "independiente") {
    resultado.avisos.push(
      "En convivencia no se crean episodios desde out/, porque podrían chocar con la cola de v1: primero haz el corte (npm run corte).",
    );
    return resultado;
  }
  const salida = await leerSalida(medios);
  const numeros = new Set(existentes.map((e) => e.numero));
  const usados = new Map(existentes.map((e) => [e.video, e.id]));
  const numeroDe = (carpeta: string) => carpetaNumerada(carpeta)?.numero ?? 0;
  /** Carpetas leídas sin «Confirmado: sí» y las que fallaron por un motivo que las descarta. */
  const sinConfirmar = new Set<string>();
  const bloqueadas = new Set<string>();
  const reportar = (donde: string, error: unknown) => {
    resultado.errores.push({ donde, motivo: motivoDe(error) });
    if (error instanceof ErrorDominio && error.codigo === "bloqueado") bloqueadas.add(donde);
  };

  const confirmadas: { carpeta: string; contenido: string }[] = [];
  for (const carpeta of salida.carpetas) {
    if (numeros.has(numeroDe(carpeta))) {
      resultado.enCola += 1;
      continue;
    }
    try {
      const contenido = await medios.leerPublicacion(carpeta);
      if (contenido === null || !estaConfirmada(contenido)) {
        resultado.sinConfirmar += 1;
        sinConfirmar.add(carpeta);
      } else confirmadas.push({ carpeta, contenido });
    } catch (error) {
      reportar(carpeta, error);
    }
  }

  const candidatos: Candidato[] = [];
  for (const { carpeta, contenido } of confirmadas) {
    try {
      const { numero, nombre } = carpetaNumerada(carpeta) as { numero: number; nombre: string };
      if (confirmadas.filter((c) => numeroDe(c.carpeta) === numero).length > 1) {
        throw new ErrorDominio("bloqueado", `Hay varias carpetas con el número ${numero}.`);
      }
      const datos = leerPublicable(contenido, numero);
      // v2 no tiene una marca que impida publicar un borrador: lo seguro es no crearlo.
      if (datos.yaPublicado) {
        throw new ErrorDominio(
          "bloqueado",
          "publicacion.md dice que ya se publicó o que no hay que volver a subirlo: no se creó.",
        );
      }
      const video = salida.videosDe(carpeta)[0];
      if (!video) {
        throw new ErrorDominio("no_encontrado", `Falta el video «${carpeta}-v<N>.mp4».`);
      }
      const portada = portadaDeCarpeta(carpeta);
      if (!salida.portadas.has(portada)) {
        const archivo = portada.slice(portada.lastIndexOf("/") + 1);
        throw new ErrorDominio("no_encontrado", `Falta la portada «${archivo}».`);
      }
      const otro = usados.get(video);
      if (otro) throw new ErrorDominio("bloqueado", `Ese video ya lo usa ${otro}.`);
      candidatos.push({ carpeta, numero, nombre, video, portada, datos });
    } catch (error) {
      reportar(carpeta, error);
    }
  }

  const listos: { candidato: Candidato; sha256: string; portadaSha256: string }[] = [];
  const videos = new Map(existentes.map((e) => [e.videoSha256, e.id]));
  // En serie a propósito (HDD).
  for (const candidato of candidatos) {
    try {
      const sha256 = await deps.hash(candidato.video);
      if (sha256 === null) throw new ErrorDominio("no_encontrado", "No existe el video.");
      const otro = videos.get(sha256);
      if (otro) {
        throw new ErrorDominio("bloqueado", `Es el mismo video que ya tiene ${otro}.`);
      }
      const portadaSha256 = await deps.hash(candidato.portada);
      if (portadaSha256 === null) {
        throw new ErrorDominio("no_encontrado", "No existe la portada.");
      }
      videos.set(sha256, idDe(candidato));
      listos.push({ candidato, sha256, portadaSha256 });
    } catch (error) {
      reportar(candidato.carpeta, error);
    }
  }

  // Plan: qué entra, qué se actualiza y qué se retira. Un error de lectura no retira nada.
  const ahora = reloj.ahora().toISOString();
  const hay = new Set(salida.carpetas);
  const sale = (e: Entrante) =>
    sinConfirmar.has(e.carpeta) ||
    !hay.has(e.carpeta) ||
    bloqueadas.has(e.carpeta) ||
    numeros.has(e.numero) ||
    existentes.some((x) => x.videoSha256 === e.videoSha256 || x.video === e.video);
  const cambios: Cambio[] = [];
  const retirados = new Set<string>();
  for (const previo of entrantes) {
    if (previo.estado === "por_revisar" && sale(previo)) {
      cambios.push({ tipo: "retirar", previo });
      retirados.add(previo.id);
    } else if (
      previo.estado === "devuelto" &&
      previo.confirmada &&
      (sinConfirmar.has(previo.carpeta) || !hay.has(previo.carpeta))
    ) {
      // Sin confirmar, la devolución sigue; al volver a confirmarla se reabre aunque el video sea igual.
      cambios.push({
        tipo: "guardar",
        entrante: { ...previo, confirmada: false, actualizadoEn: ahora },
        previo,
        entra: false,
      });
    }
  }

  const porCarpeta = new Map(entrantes.map((e) => [e.carpeta, e]));
  // La fecha propuesta es la de «Nuevo episodio»: el día siguiente al último, 15:00.
  let ultima = [
    ...existentes.map((e) => e.fechaHora),
    ...entrantes
      .filter((e) => e.estado === "por_revisar" && !retirados.has(e.id))
      .map((e) => e.fechaPropuesta),
  ]
    .sort()
    .at(-1);
  for (const { candidato, sha256, portadaSha256 } of listos) {
    const previo = porCarpeta.get(candidato.carpeta);
    const id = idDe(candidato);
    const nuevaFecha = () => {
      const dia = sumarDias(diaCdmx(ultima ?? reloj.ahora()), 1);
      const fecha = candidato.datos.fechaHora ?? `${dia}T15:00:00-06:00`;
      if (!ultima || fecha > ultima) ultima = fecha;
      return fecha;
    };
    const vigente = previo && previo.estado !== "aceptado" ? previo : undefined;
    const base = {
      id,
      carpeta: candidato.carpeta,
      numero: candidato.numero,
      nombre: candidato.nombre,
      video: candidato.video,
      videoSha256: sha256,
      portada: candidato.portada,
      portadaSha256,
      datos: datosDe(candidato.datos),
      confirmada: true,
    };
    if (!vigente) {
      const entrante: Entrante = {
        ...base,
        fechaPropuesta: nuevaFecha(),
        estado: "por_revisar",
        nota: null,
        creadoEn: ahora,
        actualizadoEn: ahora,
        resueltoEn: null,
      };
      cambios.push({ tipo: "guardar", entrante, previo, entra: true });
    } else if (vigente.estado === "por_revisar") {
      const entrante: Entrante = {
        ...vigente,
        ...base,
        fechaPropuesta: candidato.datos.fechaHora ?? vigente.fechaPropuesta,
      };
      if (!mismoContenido(vigente, entrante)) {
        cambios.push({
          tipo: "guardar",
          entrante: { ...entrante, actualizadoEn: ahora },
          previo,
          entra: false,
        });
      }
    } else if (
      sha256 !== vigente.videoSha256 ||
      !vigente.confirmada ||
      candidato.portada !== vigente.portada ||
      // Sin huella anterior no se sabe si la portada cambió: no reabre.
      (vigente.portadaSha256 !== null && vigente.portadaSha256 !== portadaSha256) ||
      JSON.stringify(base.datos) !== JSON.stringify(vigente.datos)
    ) {
      // Una versión nueva del video o la portada, textos corregidos o una confirmación nueva
      // reabren lo devuelto, con su nota anterior a la vista. Sin cambios, sigue devuelto.
      const entrante: Entrante = {
        ...vigente,
        ...base,
        fechaPropuesta: candidato.datos.fechaHora ?? vigente.fechaPropuesta,
        estado: "por_revisar",
        actualizadoEn: ahora,
        resueltoEn: null,
      };
      cambios.push({ tipo: "guardar", entrante, previo, entra: true });
    } else if (vigente.portadaSha256 === null) {
      // Sigue devuelto, pero ya queda la huella para notar el próximo cambio de portada.
      cambios.push({
        tipo: "guardar",
        entrante: { ...vigente, portadaSha256 },
        previo,
        entra: false,
      });
    }
  }

  const resumir = (final: Iterable<Entrante>, aplicados: readonly Cambio[]) => {
    for (const cambio of aplicados) {
      if (cambio.tipo === "retirar") resultado.retirados.push(cambio.previo.id);
      else if (cambio.entra) resultado.nuevos.push(cambio.entrante.id);
    }
    Object.assign(resultado, contar(final));
  };
  const proyectado = (aplicados: readonly Cambio[]) => {
    const final = new Map(entrantes.map((e) => [e.id, e]));
    for (const cambio of aplicados) {
      if (cambio.tipo === "retirar") final.delete(cambio.previo.id);
      else final.set(cambio.entrante.id, cambio.entrante);
    }
    return final.values();
  };
  if (!aplicar) {
    resumir(proyectado(cambios), cambios);
    return resultado;
  }
  if (cambios.length === 0) return resultado;

  await almacen.respaldar("antes-de-sincronizar");
  await almacen.transaccion(async (tx) => {
    if ((await leerModo(tx)) !== "independiente") {
      throw new ErrorDominio("bloqueado", "Se revirtió el corte: no se creó nada.");
    }
    const actuales = await tx.episodios.listar();
    const aplicados: Cambio[] = [];
    for (const cambio of cambios) {
      const id = cambio.tipo === "retirar" ? cambio.previo.id : cambio.entrante.id;
      const ahoraEnBase = await tx.entrantes.obtener(id);
      // Alguien aceptó, devolvió o sincronizó mientras se comparaba: no se pisa.
      if (ahoraEnBase?.estado !== cambio.previo?.estado) continue;
      if (cambio.tipo === "retirar") {
        await tx.entrantes.eliminar(id);
      } else {
        const { entrante } = cambio;
        if (
          actuales.some(
            (e) => e.numero === entrante.numero || e.videoSha256 === entrante.videoSha256,
          )
        ) {
          continue;
        }
        await tx.entrantes.guardar(entrante);
      }
      aplicados.push(cambio);
    }
    resumir(await tx.entrantes.listar(), aplicados);
  });
  return resultado;
}

interface Enlace {
  episodio: Episodio;
  video: string;
  portada: string | null;
}

/**
 * Cambia rutas de `projects/` por las de `out/` solo si los bytes son idénticos. La huella de
 * aprobación firma los hashes y no las rutas, así que se conserva tal cual.
 */
export async function reenlazarLista(
  deps: DependenciasLista,
  { aplicar }: { aplicar: boolean },
): Promise<ResultadoReenlazar> {
  const { almacen, medios, hash, reloj } = deps;
  const resultado: ResultadoReenlazar = { reenlazados: [], problemas: [], avisos: [] };
  const { modo, episodios, abiertos } = await almacen.leer(async (tx) => ({
    modo: await leerModo(tx),
    episodios: await tx.episodios.listar(),
    abiertos: new Set((await tx.trabajos.abiertos()).map((t) => t.episodioId)),
  }));
  if (modo !== "independiente") {
    resultado.avisos.push(
      "En convivencia no se reenlaza: primero haz el corte (npm run corte), porque v1 sigue usando projects/.",
    );
    return resultado;
  }
  const salida = await leerSalida(medios);
  const usados = new Map(episodios.map((e) => [e.video, e.id]));

  const enlaces: Enlace[] = [];
  for (const episodio of episodios) {
    if (!episodio.video.startsWith("projects/")) continue;
    const carpetas = salida.carpetas.filter((c) => carpetaNumerada(c)?.numero === episodio.numero);
    const [carpeta] = carpetas;
    if (!carpeta) continue;
    const reportar = (motivo: string) => resultado.problemas.push({ donde: episodio.id, motivo });
    if (carpetas.length > 1) {
      reportar(`Hay varias carpetas con el número ${episodio.numero}.`);
      continue;
    }
    if (abiertos.has(episodio.id)) {
      reportar("Tiene subidas abiertas o por revisar.");
      continue;
    }
    try {
      let video: string | undefined;
      for (const ruta of salida.videosDe(carpeta)) {
        if ((await hash(ruta)) === episodio.videoSha256) {
          video = ruta;
          break;
        }
      }
      if (!video) {
        reportar(`Ningún video de out/${carpeta}/ es idéntico al del episodio.`);
        continue;
      }
      const otro = usados.get(video);
      if (otro) {
        reportar(`Ese video ya lo usa ${otro}.`);
        continue;
      }
      let { portada } = episodio;
      const nueva = portadaDeCarpeta(carpeta);
      if (!salida.portadas.has(nueva)) {
        if (portada) {
          resultado.avisos.push(`${episodio.id}: sin portada en out/; conserva la suya.`);
        }
      } else if (portada === null) {
        resultado.avisos.push(`${episodio.id}: sigue sin portada; la de out/ no se añade sola.`);
      } else if (portada !== nueva) {
        const anterior = await hash(portada);
        if (anterior === null) {
          reportar("Falta su portada actual: no se puede comprobar que la de out/ sea la misma.");
          continue;
        }
        if (anterior !== (await hash(nueva))) {
          reportar(`La portada de out/${carpeta}/ no es idéntica a la del episodio.`);
          continue;
        }
        portada = nueva;
      }
      enlaces.push({ episodio, video, portada });
    } catch (error) {
      reportar(motivoDe(error));
    }
  }

  if (!aplicar) {
    resultado.reenlazados = enlaces.map((e) => e.episodio.id);
    return resultado;
  }
  if (enlaces.length === 0) return resultado;

  await almacen.respaldar("antes-de-reenlazar");
  await almacen.transaccion(async (tx) => {
    if ((await leerModo(tx)) !== "independiente") {
      throw new ErrorDominio("bloqueado", "Se revirtió el corte: no se reenlazó nada.");
    }
    for (const { episodio, video, portada } of enlaces) {
      const actual = await tx.episodios.obtener(episodio.id);
      const ocupado = (await tx.trabajos.abiertos(episodio.id)).length > 0;
      if (actual?.version !== episodio.version || ocupado) {
        resultado.problemas.push({ donde: episodio.id, motivo: "Cambió mientras se comparaba." });
        continue;
      }
      await tx.episodios.actualizar({ ...actual, video, portada }, actual.version);
      await tx.bitacora.agregar({
        ts: reloj.ahora().toISOString(),
        evento: "reenlace",
        origen: "v2",
        episodioId: actual.id,
        actor: "lista",
        datos: { antes: { video: actual.video, portada: actual.portada }, video, portada },
      });
      resultado.reenlazados.push(actual.id);
    }
  });
  return resultado;
}
