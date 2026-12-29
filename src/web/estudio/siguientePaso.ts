/**
 * El único botón principal de la barra fija. Función pura: decide el paso a partir de lo que
 * hay en pantalla y de lo que el servidor considera pendiente.
 */
import type { SiguientePaso } from "../api/tipos.ts";

export type TipoPaso =
  | "guardar"
  | "corregir"
  | "aprobar"
  | "programar"
  | "copiar"
  | "listo"
  | "subiendo";

export interface EntradaPaso {
  /** Hay cambios sin guardar. */
  sucio: boolean;
  /** Lo escrito tiene errores de validación. */
  hayErrores: boolean;
  soloLectura: boolean;
  /** Alguna red del episodio tiene una subida en curso. */
  subiendo: boolean;
  servidor: SiguientePaso;
}

export interface Paso {
  tipo: TipoPaso;
  etiqueta: string;
  /** Sin acción posible: se muestra como texto. */
  accionable: boolean;
}

const PASOS: Record<TipoPaso, Paso> = {
  guardar: { tipo: "guardar", etiqueta: "Guardar", accionable: true },
  corregir: { tipo: "corregir", etiqueta: "Corregir", accionable: true },
  aprobar: { tipo: "aprobar", etiqueta: "Aprobar", accionable: true },
  programar: { tipo: "programar", etiqueta: "Programar / Subir", accionable: true },
  copiar: { tipo: "copiar", etiqueta: "Copiar texto", accionable: true },
  subiendo: { tipo: "subiendo", etiqueta: "Subiendo…", accionable: false },
  listo: { tipo: "listo", etiqueta: "Todo listo", accionable: false },
};

export function siguientePaso({
  sucio,
  hayErrores,
  soloLectura,
  subiendo,
  servidor,
}: EntradaPaso): Paso {
  if (sucio && !soloLectura) return PASOS.guardar;
  if (subiendo) return PASOS.subiendo;
  if (servidor === "corregir") return PASOS.corregir;
  if (hayErrores && !soloLectura && (servidor === "aprobar" || servidor === "programar")) {
    return PASOS.corregir;
  }
  if (servidor === "aprobar") return PASOS.aprobar;
  if (servidor === "programar") return PASOS.programar;
  if (servidor === "manual") return PASOS.copiar;
  return PASOS.listo;
}
