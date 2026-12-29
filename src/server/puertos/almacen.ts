/**
 * Puerto de persistencia (plan §5.1). Asíncrono para admitir PostgreSQL.
 * Dentro de `leer` y `transaccion` está prohibido hacer red, hashes o disco, y no se anidan.
 */
import type {
  Comentario,
  EstadoComentariosRed,
  FiltroComentarios,
} from "../../compartido/comentarios.ts";
import type { EstadoMetricasRed, LecturaMetricas } from "../../compartido/metricas.ts";
import type { Red } from "../../compartido/redes.ts";
import type { Episodio, EstadoTrabajo } from "../../compartido/tipos.ts";

export interface Trabajo {
  id: string;
  peticionId: string;
  peticionHash: string;
  episodioId: string;
  red: Red;
  ciclo: number;
  idempotencyKey: string;
  huella: string;
  inmediato: boolean;
  estado: EstadoTrabajo;
  puntoSinRetorno: boolean;
  idRemoto: string | null;
  bytesEnviados: number;
  bytesTotal: number;
  error: string | null;
  creadoEn: string;
  iniciadoEn: string | null;
  terminadoEn: string | null;
}

export type CambiosTrabajo = Partial<
  Pick<
    Trabajo,
    | "estado"
    | "puntoSinRetorno"
    | "idRemoto"
    | "bytesEnviados"
    | "bytesTotal"
    | "error"
    | "iniciadoEn"
    | "terminadoEn"
  >
>;

export interface EventoNuevo {
  ts: string;
  evento: string;
  origen: "v2" | "v1";
  /** Única; evita importar dos veces la misma línea de v1. */
  claveOrigen?: string | null;
  actor?: string | null;
  episodioId?: string | null;
  red?: Red | null;
  /** El almacén lo pasa siempre por `ocultar()`. */
  datos: unknown;
}

export interface Evento extends Required<EventoNuevo> {
  id: number;
}

export interface FiltroBitacora {
  /** `id` del último evento ya recibido. */
  cursor?: number | undefined;
  limite?: number | undefined;
  episodioId?: string | undefined;
  evento?: string | undefined;
}

export interface HashGuardado {
  mtimeNs: string;
  tamano: number;
  sha256: string;
}

export interface Sesion {
  tokenSha256: string;
  usuario: string;
  expiraEn: string;
}

export type EstadoEntrante = "por_revisar" | "devuelto" | "aceptado";

/** Lo publicable que se leyó de `publicacion.md` cuando la carpeta quedó confirmada. */
export interface DatosEntrante {
  /** `Salida` del archivo; `null` si no trae. */
  fechaHora: string | null;
  madeForKids: boolean;
  aiDisclosure: boolean;
  redes: Record<Red, { titulo: string | null; texto: string; hashtags: string[] }>;
}

/** Una carpeta confirmada de `out/` que espera revisión. No es un episodio. */
export interface Entrante {
  /** Como el id del episodio que será: `ep05-leon`. */
  id: string;
  carpeta: string;
  numero: number;
  nombre: string;
  video: string;
  videoSha256: string;
  portada: string;
  /** `null` en las filas anteriores a que se guardara. */
  portadaSha256: string | null;
  datos: DatosEntrante;
  /** `Salida` o el día siguiente al último, 15:00. */
  fechaPropuesta: string;
  estado: EstadoEntrante;
  /** Última devolución; se conserva si una versión nueva lo reabre. */
  nota: string | null;
  /** La última sincronización vio la carpeta con «Confirmado: sí». */
  confirmada: boolean;
  creadoEn: string;
  actualizadoEn: string;
  resueltoEn: string | null;
}

export interface Tx {
  entrantes: {
    /** Ordenados por número. */
    listar(): Promise<Entrante[]>;
    obtener(id: string): Promise<Entrante | null>;
    /** Inserta o reemplaza por `id`. */
    guardar(entrante: Entrante): Promise<void>;
    eliminar(id: string): Promise<void>;
  };
  episodios: {
    /** Ordenados por número. */
    listar(): Promise<Episodio[]>;
    obtener(id: string): Promise<Episodio | null>;
    insertar(episodio: Episodio): Promise<void>;
    /** Devuelve el episodio con la versión nueva; lanza `ConflictoVersion`. */
    actualizar(episodio: Episodio, versionEsperada: number): Promise<Episodio>;
    /** Borra el episodio y todo lo que cuelga de él; la bitácora se conserva. */
    eliminar(id: string): Promise<void>;
  };
  trabajos: {
    /** Lanza `ErrorDominio("bloqueado")` si rompe la unicidad. */
    crear(trabajo: Trabajo): Promise<void>;
    porPeticion(peticionId: string): Promise<Trabajo[]>;
    /** Pasa a `en_curso` el pendiente más antiguo. */
    reclamarSiguiente(ahora: string): Promise<Trabajo | null>;
    actualizar(id: string, cambios: CambiosTrabajo): Promise<Trabajo>;
    /** Pendientes, en curso o inciertos. */
    abiertos(episodioId?: string): Promise<Trabajo[]>;
    /** Del más reciente al más antiguo. */
    listar(limite?: number): Promise<Trabajo[]>;
  };
  bitacora: {
    /** `false` si la `claveOrigen` ya existía. Solo se admiten inserciones. */
    agregar(evento: EventoNuevo): Promise<boolean>;
    listar(filtro?: FiltroBitacora): Promise<{ eventos: Evento[]; siguiente: number | null }>;
    clavesOrigen(): Promise<Set<string>>;
  };
  ajustes: {
    leer(clave: string): Promise<string | null>;
    guardar(clave: string, valor: string): Promise<void>;
  };
  alertas: {
    descartadas(): Promise<Set<string>>;
    descartar(clave: string, ts: string): Promise<void>;
  };
  hashes: {
    leer(ruta: string): Promise<HashGuardado | null>;
    guardar(ruta: string, hash: HashGuardado): Promise<void>;
  };
  sesiones: {
    crear(sesion: Sesion): Promise<void>;
    obtener(tokenSha256: string): Promise<Sesion | null>;
    borrar(tokenSha256: string): Promise<void>;
    /** Borra las vencidas. */
    purgar(ahora: string): Promise<void>;
  };
  metricas: {
    /** Guarda la lectura; `false` si no cambió nada respecto a la última de ese episodio y red. */
    guardar(lectura: LecturaMetricas): Promise<boolean>;
    /** Todas las lecturas, de la más antigua a la más reciente. */
    historial(filtro?: { episodioId?: string; red?: Red }): Promise<LecturaMetricas[]>;
    estados(): Promise<EstadoMetricasRed[]>;
    guardarEstado(estado: EstadoMetricasRed): Promise<void>;
  };
  avisos: {
    /** Claves de alertas ya avisadas fuera de la app. */
    enviados(): Promise<Set<string>>;
    marcar(claves: readonly string[], ts: string): Promise<void>;
    /** Olvida las claves dadas: si la alerta reaparece, se vuelve a avisar. */
    olvidar(claves: readonly string[]): Promise<void>;
  };
  comentarios: {
    /** Inserta los nuevos (los repetidos no se tocan); devuelve cuántos eran nuevos. */
    guardarNuevos(comentarios: readonly Comentario[]): Promise<number>;
    /** Más recientes primero. */
    listar(filtro?: FiltroComentarios): Promise<Comentario[]>;
    obtener(id: string): Promise<Comentario | null>;
    /** `ids` omitido: todos. */
    marcarLeidos(ids?: readonly string[]): Promise<void>;
    /** Fija la respuesta; `false` si ya tenía una. */
    marcarRespondido(id: string, ts: string, respuesta: string | null): Promise<boolean>;
    contarNoLeidos(): Promise<number>;
    estados(): Promise<EstadoComentariosRed[]>;
    guardarEstado(estado: EstadoComentariosRed): Promise<void>;
  };
  importacion: {
    /** Unidad → digest de v1 en la última importación. */
    base(): Promise<Map<string, string>>;
    guardarBase(unidad: string, digest: string): Promise<void>;
  };
}

export interface Almacen {
  leer<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  transaccion<T>(fn: (tx: Tx) => Promise<T>): Promise<T>;
  /** Copia consistente de la base; `null` si vive en memoria. */
  respaldar(etiqueta: string): Promise<string | null>;
  cerrar(): Promise<void>;
}

export type ModoOperacion = "convivencia" | "independiente";

export async function leerModo(tx: Tx): Promise<ModoOperacion> {
  return (await tx.ajustes.leer("modo")) === "independiente" ? "independiente" : "convivencia";
}
