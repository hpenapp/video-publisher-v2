import type { Red } from "./redes.ts";

export type EstadoRed = "borrador" | "aprobado" | "programado" | "publicado" | "error";
export type EstadoTrabajo =
  | "pendiente"
  | "en_curso"
  | "exito"
  | "fallido"
  | "incierto"
  | "descartado";

/** Una por episodio y red. */
export interface Publicacion {
  red: Red;
  /** Solo en YouTube. */
  titulo: string | null;
  texto: string;
  hashtags: string[];
  /** `null` = hereda la del episodio. */
  fechaHora: string | null;
  estado: EstadoRed;
  idempotencyKey: string;
  ciclo: number;
  idRemoto: string | null;
  url: string | null;
  ultimoError: string | null;
  nota: string | null;
}

export interface Aprobacion {
  por: string;
  fecha: string;
  huella: string;
  textoDelSi: string;
}

export interface Episodio {
  id: string;
  numero: number;
  /** Concurrencia optimista; la incrementa el almacén al guardar. */
  version: number;
  /** Rutas relativas a CONTENT_CREATOR_ROOT, con «/». */
  video: string;
  videoSha256: string;
  portada: string | null;
  fechaHora: string;
  madeForKids: boolean;
  aiDisclosure: boolean;
  aprobacion: Aprobacion | null;
  redes: Record<Red, Publicacion>;
}

/** Lo mínimo de un trabajo que necesitan las reglas puras. */
export interface TrabajoRef {
  red: Red;
  estado: EstadoTrabajo;
}

export interface Problema {
  red?: Red;
  campo: string;
  codigo: string;
  mensaje: string;
  nivel: "error" | "aviso";
}

export type CodigoError =
  | "datos_invalidos"
  | "sin_sesion"
  | "origen_prohibido"
  | "ruta_prohibida"
  | "publicacion_desactivada"
  | "no_encontrado"
  | "version_obsoleta"
  | "bloqueado"
  | "aprobacion_invalida"
  | "plan_obsoleto"
  | "idempotencia"
  | "servicio_externo"
  | "interno";

export class ErrorDominio extends Error {
  readonly codigo: CodigoError;
  readonly detalles: unknown;

  constructor(codigo: CodigoError, mensaje: string, detalles?: unknown) {
    super(mensaje);
    this.name = "ErrorDominio";
    this.codigo = codigo;
    this.detalles = detalles;
  }
}
