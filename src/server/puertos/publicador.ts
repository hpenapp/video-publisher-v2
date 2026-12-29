/** Puerto de publicación en las redes (plan §4.6). */
import type { Readable } from "node:stream";
import type { Metricas } from "../../compartido/metricas.ts";
import type { Red } from "../../compartido/redes.ts";
import type { Episodio } from "../../compartido/tipos.ts";

export interface ContextoPublicacion {
  /** `fin` inclusivo. */
  medio: { tamano: number; abrir(inicio?: number, fin?: number): Readable };
  /** Se persiste como máximo una vez por segundo. */
  progreso(enviados: number, total: number): void;
  /** Queda persistido ANTES de resolver: solo entonces se puede enviar lo irreversible. */
  puntoSinRetorno(idRemoto?: string): Promise<void>;
  senal: AbortSignal;
  inmediato: boolean;
}

export interface Comprobacion {
  ok: boolean;
  mensaje: string;
}

export interface Simulacion {
  red: Red;
  listo: boolean;
  programaEnPlataforma: boolean;
  payload: unknown;
  /** `neutro`: no se comprobó; no es ni correcto ni falla. */
  checks: { ok: boolean; texto: string; neutro?: boolean }[];
  pendientesManuales: string[];
}

export interface ResultadoPublicacion {
  estado: "aprobado" | "programado" | "publicado";
  idRemoto: string;
  url: string | null;
  nota: string | null;
}

/** Lo que Zernio dice de un post ya programado. `pendiente`: todavía no hay veredicto. */
export type EstadoRemoto =
  | { estado: "pendiente" }
  | { estado: "publicado"; url: string | null }
  | { estado: "error"; mensaje: string };

/** Lectura de las métricas de un post ya publicado. */
export type ResultadoMetricas =
  | { estado: "ok"; metricas: Metricas }
  /** La red aún no entrega números de ese post. */
  | { estado: "pendiente" }
  /** Falta credencial, permiso o plan: no es un fallo del sistema y no se reintenta de inmediato. */
  | { estado: "sin_permiso"; mensaje: string };

/** Franja semanal en UTC (`dia`: 0 = lunes) con sus interacciones promedio. */
export interface FranjaRemota {
  dia: number;
  hora: number;
  promedio: number;
  publicaciones: number;
}

export interface Publicador {
  red: Red;
  /** La red se programa por API (Zernio): admite fecha futura y consulta de estado. */
  programa?: boolean;
  /**
   * Cuando es `true`, el sondeo solo consulta publicaciones `programado` cuya fecha efectiva ya
   * pasó («Por confirmar»), para ahorrar cuota.
   */
  sondearSoloVencidos?: boolean;
  /** Solo lectura; consulta el estado de un post ya programado (cualquier red con consulta remota). */
  consultar?(idRemoto: string, senal?: AbortSignal): Promise<EstadoRemoto>;
  /** Borra un post aún programado para poder crearlo de nuevo. No falla si ya no existe. */
  cancelar?(idRemoto: string): Promise<void>;
  /** Solo lectura; métricas del post. Lanza si el fallo es pasajero (se reintenta más tarde). */
  metricas?(idRemoto: string, senal?: AbortSignal): Promise<ResultadoMetricas>;
  /** Solo lectura; mejores franjas que calcula la propia plataforma (Zernio). */
  mejoresHoras?(senal?: AbortSignal): Promise<FranjaRemota[]>;
  /** Variables obligatorias que no están definidas. */
  faltantes(): string[];
  /** Sin red. */
  simular(episodio: Episodio, ahora: Date): Simulacion;
  publicar(episodio: Episodio, contexto: ContextoPublicacion): Promise<ResultadoPublicacion>;
  /** Solo lectura; `null` = no soportado. */
  comprobar(): Promise<Comprobacion | null>;
}

export type Publicadores = Record<Red, Publicador>;

/** `seguro`: no quedó nada en la plataforma. `incierto`: hay que revisarla antes de reintentar. */
export type TipoFallo = "seguro" | "incierto";

export class ErrorPublicacion extends Error {
  readonly tipo: TipoFallo;
  readonly idRemoto: string | undefined;

  constructor(tipo: TipoFallo, mensaje: string, idRemoto?: string) {
    super(mensaje);
    this.name = "ErrorPublicacion";
    this.tipo = tipo;
    this.idRemoto = idRemoto;
  }
}
