/** `EpisodioVista` (plan §6). Puro: recibe hashes, trabajos y la hora. */
import { textoCompleto } from "../../compartido/contadores.ts";
import {
  aprobacionVigente,
  type EstadoVisible,
  estadoEpisodio,
  estadoVisible,
  fechaEfectiva,
  redesEnPlataforma,
} from "../../compartido/estados.ts";
import { REDES, type Red } from "../../compartido/redes.ts";
import type { Episodio, EstadoRed, Problema, Publicacion } from "../../compartido/tipos.ts";
import { validarEpisodio } from "../../compartido/validacion.ts";
import type { Trabajo } from "../puertos/almacen.ts";
import { calcularHuella } from "./huella.ts";

export type SiguientePaso = "corregir" | "aprobar" | "programar" | "manual" | "ninguno";

export interface PublicacionVista extends Publicacion {
  fechaEfectiva: string;
  estadoVisible: EstadoVisible;
  textoCompleto: string;
  /** El más reciente del ciclo actual. */
  trabajo: Trabajo | null;
  /** Se programa por API (Zernio): admite fecha futura y el estado se consulta solo. */
  programaPorApi: boolean;
}

/** Lo que hay en la carpeta `out/` del episodio y todavía no usa. */
export interface VersionOut {
  portada: string | null;
  portadaNueva: boolean;
  video: string | null;
  videoNuevo: boolean;
}

export interface EpisodioVista extends Omit<Episodio, "redes"> {
  redes: Record<Red, PublicacionVista>;
  huellaActual: string;
  aprobacionVigente: boolean;
  estado: EstadoRed;
  bloqueadoPor: Red[];
  soloLectura: boolean;
  problemas: Problema[];
  siguientePaso: SiguientePaso;
  medios: { video: boolean; portada: boolean };
  /** La de la portada en disco; `null` si no tiene o no existe. */
  portadaSha256: string | null;
  /** `null` si no puede cambiar de medios, no hay carpeta en `out/` o ya usa lo último. */
  versionOut: VersionOut | null;
}

export interface ContextoVista {
  /** `null` = el archivo no existe. */
  hashVideo: string | null;
  hashPortada: string | null;
  /** Los de este episodio. */
  trabajos: readonly Trabajo[];
  ahora: Date;
  /** Redes que se programan por API (Instagram y TikTok vía Zernio). */
  programan?: readonly Red[];
  /** Lo último de la carpeta `out/` con el número del episodio. */
  salida?: { video: string | null; portada: string | null };
}

function versionOut(episodio: Episodio, { salida, hashVideo }: ContextoVista): VersionOut | null {
  if (!salida) return null;
  const { video, portada } = salida;
  // Mismo nombre con otro contenido también es un video nuevo.
  const videoNuevo =
    video !== null &&
    (video !== episodio.video || (hashVideo !== null && hashVideo !== episodio.videoSha256));
  const portadaNueva = portada !== null && portada !== episodio.portada;
  return videoNuevo || portadaNueva ? { video, videoNuevo, portada, portadaNueva } : null;
}

function siguientePaso(
  vista: Omit<EpisodioVista, "siguientePaso">,
  programan: readonly Red[],
): SiguientePaso {
  const redes = REDES.map((red) => vista.redes[red]);
  if (redes.some((p) => p.estadoVisible === "subiendo")) return "ninguno";
  if (redes.every((p) => p.estado === "publicado")) return "ninguno";
  if (redes.some((p) => p.estadoVisible === "revisar")) return "manual";

  const faltanMedios = !vista.medios.video || (vista.portada !== null && !vista.medios.portada);
  const errores = vista.problemas.some((problema) => problema.nivel === "error");
  if (!vista.soloLectura && (errores || faltanMedios)) return "corregir";

  const pendientes = redes.filter((p) => p.estado === "borrador" || p.estado === "aprobado");
  if (pendientes.length > 0) {
    if (!vista.aprobacionVigente) return vista.soloLectura ? "manual" : "aprobar";
    // Instagram solo programa con Zernio; lo que ya está en el buzón se termina a mano.
    const sube = (red: Red) => red !== "instagram" || programan.includes(red);
    return pendientes.some((p) => sube(p.red) && p.idRemoto === null) ? "programar" : "manual";
  }
  return redes.some((p) => p.estadoVisible === "por_confirmar") ? "manual" : "ninguno";
}

export function construirVista(episodio: Episodio, contexto: ContextoVista): EpisodioVista {
  const { hashVideo, hashPortada, trabajos, ahora, programan = [] } = contexto;
  const huellaActual = calcularHuella(episodio, hashVideo, hashPortada);
  const bloqueadoPor = redesEnPlataforma(episodio);
  const abierto = trabajos.some((t) => ["pendiente", "en_curso", "incierto"].includes(t.estado));

  const redes = Object.fromEntries(
    REDES.map((red) => {
      const publicacion = episodio.redes[red];
      const fecha = fechaEfectiva(episodio, red);
      const delCiclo = trabajos
        .filter((t) => t.red === red && t.ciclo === publicacion.ciclo)
        .toSorted((a, b) => a.creadoEn.localeCompare(b.creadoEn));
      const vista: PublicacionVista = {
        ...publicacion,
        fechaEfectiva: fecha,
        estadoVisible: estadoVisible(publicacion, { fechaEfectiva: fecha, trabajos, ahora }),
        textoCompleto: textoCompleto(red, publicacion.texto, publicacion.hashtags),
        trabajo: delCiclo.at(-1) ?? null,
        programaPorApi: programan.includes(red),
      };
      return [red, vista];
    }),
  ) as Record<Red, PublicacionVista>;

  const soloLectura = bloqueadoPor.length > 0 || abierto;
  const vista = {
    ...episodio,
    redes,
    huellaActual,
    aprobacionVigente: aprobacionVigente(episodio, huellaActual),
    estado: estadoEpisodio(episodio),
    bloqueadoPor,
    soloLectura,
    problemas: validarEpisodio(episodio),
    medios: {
      video: hashVideo !== null,
      portada: episodio.portada !== null && hashPortada !== null,
    },
    portadaSha256: episodio.portada === null ? null : hashPortada,
    // Los medios solo se cambian mientras el episodio se puede editar (`estados.editar`).
    versionOut: soloLectura ? null : versionOut(episodio, contexto),
  };
  return { ...vista, siguientePaso: siguientePaso(vista, programan) };
}
