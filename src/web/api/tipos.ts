/** Tipos de las respuestas de la API, tomados del servidor solo como tipos (se borran al compilar). */
import type {
  BandejaComentarios,
  Comentario,
  EstadoComentariosRed,
} from "../../compartido/comentarios.ts";
import type { Red } from "../../compartido/redes.ts";
import type { CodigoError } from "../../compartido/tipos.ts";
import type { Conexion, ConexionZernio } from "../../server/casos/conexiones.ts";
import type {
  EntranteVista,
  ListaEntrantes,
  ResultadoAceptar,
  ResultadoLote,
} from "../../server/casos/entrantes.ts";
import type { ResultadoEscaneo } from "../../server/casos/escaner.ts";
import type { CambioImportacion, ConflictoImportacion } from "../../server/casos/importar-v1.ts";
import type { ResultadoSincronizar } from "../../server/casos/lista.ts";
import type { ResultadoSimulacion } from "../../server/casos/publicar.ts";
import type { PlanReprogramacion } from "../../server/casos/reprogramar.ts";
import type { ModoPublicacion } from "../../server/config.ts";
import type { Embudo } from "../../server/dominio/embudo.ts";
import type { Alerta, Hueco, KpiRed, Resumen } from "../../server/dominio/resumen.ts";
import type { EpisodioVista, VersionOut } from "../../server/dominio/vista.ts";
import type { Evento, Trabajo } from "../../server/puertos/almacen.ts";

export type { PublicacionVista, SiguientePaso } from "../../server/dominio/vista.ts";
export type { Simulacion } from "../../server/puertos/publicador.ts";
export type {
  Alerta,
  BandejaComentarios,
  CambioImportacion,
  Comentario,
  Conexion,
  ConexionZernio,
  ConflictoImportacion,
  Embudo,
  EntranteVista,
  EpisodioVista,
  EstadoComentariosRed,
  Evento,
  Hueco,
  KpiRed,
  ListaEntrantes,
  PlanReprogramacion,
  ResultadoAceptar,
  ResultadoEscaneo,
  ResultadoLote,
  ResultadoSimulacion,
  ResultadoSincronizar,
  Resumen,
  Trabajo,
  VersionOut,
};

export interface EmbudoVista {
  embudo: Embudo;
  escaneo: ResultadoEscaneo | null;
}

export interface ConfigVista {
  modoPublicacion: ModoPublicacion;
  modo: "convivencia" | "independiente";
  zona: string;
}

export interface SesionVista {
  requerida: boolean;
  activa: boolean;
}

export interface ResultadoEdicion {
  episodio: EpisodioVista;
  cambios: string[];
  invalidada: boolean;
}

export interface ResultadoPublicar {
  trabajos: Trabajo[];
  omitidas: { red: Red; motivo: string }[];
}

export interface VideoDescubierto {
  ruta: string;
  slug: string;
  version: number;
}

export interface Descubrimiento {
  videosNuevos: VideoDescubierto[];
  versionesNuevas: (VideoDescubierto & { episodioId: string; versionActual: number })[];
  portadas: { ruta: string }[];
}

export type CodigoErrorApi =
  | CodigoError
  | "cuerpo_demasiado_grande"
  | "tipo_no_soportado"
  | "demasiados_intentos";

export interface PaginaBitacora {
  eventos: Evento[];
  siguiente: number | null;
}

/** Vista previa de «Sincronizar desde v1» (el servidor no envía los datos de origen). */
export interface PlanImportacionVista {
  digest: string;
  nuevos: string[];
  actualizados: CambioImportacion[];
  sinCambios: string[];
  conflictos: ConflictoImportacion[];
  avisos: string[];
  eventosNuevos: number;
}

export interface ResultadoImportacion extends PlanImportacionVista {
  aplicado: boolean;
}

export type { CuerpoVincularExterno } from "../../compartido/esquemas.ts";
export type {
  PendienteExterno,
  PostExterno,
  RedExterna,
  ResultadoSincronizarExternos,
  ResultadoVincularExterno,
  SugerenciaExterno,
  VistaExternos,
} from "../../compartido/externos.ts";
export type {
  FilaEpisodioMetricas,
  Franja,
  MejoresHorasRed,
  Metricas,
  PanelMetricas,
  PuntoSerie,
  RangoDias,
  RedDeEpisodio,
  RedMetricas,
  ResultadoActualizarMetricas,
} from "../../compartido/metricas.ts";
