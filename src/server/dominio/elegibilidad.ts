/** Qué fecha admite cada red para subir (plan §4.6). Puro: recibe la hora. */
import { fechaEfectiva } from "../../compartido/estados.ts";
import { instante } from "../../compartido/fechas.ts";
import type { Red } from "../../compartido/redes.ts";
import type { Episodio } from "../../compartido/tipos.ts";

const MINUTO = 60_000;
const DIA = 24 * 60 * MINUTO;
export const MARGEN_MINUTOS = 10;
export const MAXIMO_DIAS_FACEBOOK = 29;
export const HORAS_ATRASO_INSTAGRAM = 24;

/** `null` si la fecha sirve para esa red. */
export function motivoDeFecha(
  episodio: Episodio,
  red: Red,
  ahora: Date,
  /** La red se programa por API (Zernio): Instagram también exige una fecha futura. */
  programa = false,
): string | null {
  const fecha = instante(fechaEfectiva(episodio, red));
  if (red === "instagram" && !programa) {
    return fecha >= ahora.getTime() - HORAS_ATRASO_INSTAGRAM * 60 * MINUTO
      ? null
      : `La fecha pasó hace más de ${HORAS_ATRASO_INSTAGRAM} horas.`;
  }
  if (fecha < ahora.getTime() + MARGEN_MINUTOS * MINUTO) {
    return `La fecha debe estar al menos ${MARGEN_MINUTOS} minutos en el futuro.`;
  }
  if (red === "facebook" && fecha > ahora.getTime() + MAXIMO_DIAS_FACEBOOK * DIA) {
    return `Facebook solo programa hasta ${MAXIMO_DIAS_FACEBOOK} días en adelante.`;
  }
  return null;
}

/** Fecha y, en Instagram sin Zernio, las condiciones de «publicar ahora». */
export function motivoDeElegibilidad(
  episodio: Episodio,
  red: Red,
  peticion: { redes: readonly Red[]; inmediato: boolean; ahora: Date; programa?: boolean },
): string | null {
  const programa = peticion.programa === true;
  // Con Zernio, «ahora» no depende de la fecha: se publica en cuanto Zernio lo procesa.
  if (programa && peticion.inmediato) return null;
  if (red === "instagram" && !programa) {
    if (!peticion.inmediato) {
      return "Instagram no programa por API: solo admite «publicar ahora».";
    }
    if (peticion.redes.length !== 1) {
      return "«Publicar ahora» en Instagram se pide solo, sin otras redes.";
    }
  }
  return motivoDeFecha(episodio, red, peticion.ahora, programa);
}
