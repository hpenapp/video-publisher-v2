/** Valores del formulario del Estudio y su conversión desde/hacia la API. Todo puro. */
import type { CambiosRed, CuerpoEditarEpisodio } from "../../compartido/esquemas.ts";
import { DESFASE } from "../../compartido/fechas.ts";
import { REDES, type Red } from "../../compartido/redes.ts";
import type { Episodio, Problema, Publicacion } from "../../compartido/tipos.ts";
import { validarEpisodio } from "../../compartido/validacion.ts";
import type { EpisodioVista } from "../api/tipos.ts";

export interface FormularioRed {
  /** Solo YouTube; en las demás redes queda vacío. */
  titulo: string;
  texto: string;
  /** Hashtags separados por espacios. */
  hashtags: string;
  /** Formato de `datetime-local` (`AAAA-MM-DDTHH:MM`); vacío = hereda la del episodio. */
  fechaHora: string;
}

export interface Formulario {
  fechaHora: string;
  madeForKids: boolean;
  aiDisclosure: boolean;
  video: string;
  /** Vacío = sin portada. */
  portada: string;
  redes: Record<Red, FormularioRed>;
}

const PATRON_LOCAL = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/;

/** CDMX no cambia de horario: las fechas guardadas siempre llevan `-06:00`. */
export function aCampoLocal(fechaHora: string): string {
  return fechaHora.endsWith(`:00${DESFASE}`) ? fechaHora.slice(0, 16) : fechaHora;
}

/** Lo que no tiene el formato esperado pasa tal cual, para que la validación lo marque. */
export function aFechaHora(local: string): string {
  return PATRON_LOCAL.test(local) ? `${local}:00${DESFASE}` : local;
}

export function hashtagsDe(texto: string): string[] {
  return texto.split(/[\s,]+/).filter((valor) => valor !== "");
}

export function deEpisodio(episodio: Episodio): Formulario {
  return {
    fechaHora: aCampoLocal(episodio.fechaHora),
    madeForKids: episodio.madeForKids,
    aiDisclosure: episodio.aiDisclosure,
    video: episodio.video,
    portada: episodio.portada ?? "",
    redes: Object.fromEntries(
      REDES.map((red) => {
        const p = episodio.redes[red];
        const formulario: FormularioRed = {
          titulo: p.titulo ?? "",
          texto: p.texto,
          hashtags: p.hashtags.join(" "),
          fechaHora: p.fechaHora === null ? "" : aCampoLocal(p.fechaHora),
        };
        return [red, formulario];
      }),
    ) as Record<Red, FormularioRed>,
  };
}

function normalizar(formulario: Formulario) {
  return {
    ...formulario,
    redes: Object.fromEntries(
      REDES.map((red) => [
        red,
        {
          ...formulario.redes[red],
          hashtags: hashtagsDe(formulario.redes[red].hashtags).join(" "),
        },
      ]),
    ),
  };
}

export function iguales(a: Formulario, b: Formulario): boolean {
  return JSON.stringify(normalizar(a)) === JSON.stringify(normalizar(b));
}

/** El episodio tal como quedaría con lo escrito: sirve para validar sin esperar al servidor. */
export function episodioConFormulario(episodio: Episodio, formulario: Formulario): Episodio {
  return {
    ...episodio,
    fechaHora: aFechaHora(formulario.fechaHora),
    madeForKids: formulario.madeForKids,
    aiDisclosure: formulario.aiDisclosure,
    redes: Object.fromEntries(
      REDES.map((red) => {
        const f = formulario.redes[red];
        const publicacion: Publicacion = {
          ...episodio.redes[red],
          titulo: red === "youtube" ? f.titulo : null,
          texto: f.texto,
          hashtags: hashtagsDe(f.hashtags),
          fechaHora: f.fechaHora === "" ? null : aFechaHora(f.fechaHora),
        };
        return [red, publicacion];
      }),
    ) as Record<Red, Publicacion>,
  };
}

export function problemasDe(episodio: EpisodioVista, formulario: Formulario): Problema[] {
  return validarEpisodio(episodioConFormulario(episodio, formulario));
}

/** Identificador del control de un campo (para enfocarlo desde «Corregir»). */
export function idCampo(red: Red | "episodio", campo: string): string {
  return `campo-${red}-${campo}`;
}

export function cuerpoEdicion(
  episodio: EpisodioVista,
  formulario: Formulario,
  version: number,
): CuerpoEditarEpisodio {
  const completo = episodioConFormulario(episodio, formulario);
  const redes: Partial<Record<Red, CambiosRed>> = {};
  for (const red of REDES) {
    const publicacion = completo.redes[red];
    redes[red] = {
      ...(red === "youtube" ? { titulo: publicacion.titulo ?? "" } : {}),
      texto: publicacion.texto,
      hashtags: publicacion.hashtags,
      fechaHora: publicacion.fechaHora,
    };
  }
  return {
    version,
    fechaHora: completo.fechaHora,
    madeForKids: formulario.madeForKids,
    aiDisclosure: formulario.aiDisclosure,
    ...(formulario.video !== episodio.video ? { video: formulario.video } : {}),
    ...(formulario.portada !== (episodio.portada ?? "")
      ? { portada: formulario.portada === "" ? null : formulario.portada }
      : {}),
    redes,
  };
}
