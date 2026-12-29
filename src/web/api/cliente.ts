/** Cliente HTTP tipado. Los cuerpos se validan con los mismos esquemas que usa el servidor. */

import type { FiltroComentarios } from "../../compartido/comentarios.ts";
import {
  type CuerpoAceptarEntrante,
  type CuerpoAprobar,
  type CuerpoCrearEpisodio,
  type CuerpoDevolverEntrante,
  type CuerpoEditarEpisodio,
  type CuerpoMarcar,
  type CuerpoPublicar,
  type CuerpoReprogramar,
  type CuerpoReprogramarSimular,
  type CuerpoResponderComentario,
  type CuerpoSimular,
  type CuerpoVincularExterno,
  esquemaAceptarEntrante,
  esquemaAceptarLote,
  esquemaAprobar,
  esquemaCrearEpisodio,
  esquemaDescartarAlerta,
  esquemaDevolverEntrante,
  esquemaEditarEpisodio,
  esquemaEliminarEpisodio,
  esquemaImportar,
  esquemaMarcar,
  esquemaMarcarLeidos,
  esquemaPublicar,
  esquemaReprogramar,
  esquemaReprogramarSimular,
  esquemaResponderComentario,
  esquemaRestablecer,
  esquemaSesion,
  esquemaSimular,
  esquemaSincronizarExternos,
  esquemaVacio,
  esquemaVincularExterno,
} from "../../compartido/esquemas.ts";
import type { Red } from "../../compartido/redes.ts";
import type {
  BandejaComentarios,
  Comentario,
  Conexion,
  ConexionZernio,
  ConfigVista,
  Descubrimiento,
  EmbudoVista,
  EpisodioVista,
  ListaEntrantes,
  MejoresHorasRed,
  PaginaBitacora,
  PanelMetricas,
  PlanImportacionVista,
  PlanReprogramacion,
  RangoDias,
  RedExterna,
  ResultadoAceptar,
  ResultadoActualizarMetricas,
  ResultadoEdicion,
  ResultadoEscaneo,
  ResultadoImportacion,
  ResultadoLote,
  ResultadoPublicar,
  ResultadoSimulacion,
  ResultadoSincronizar,
  ResultadoSincronizarExternos,
  ResultadoVincularExterno,
  Resumen,
  SesionVista,
  Trabajo,
  VistaExternos,
} from "./tipos.ts";

export class ErrorApi extends Error {
  readonly estado: number;
  readonly codigo: string;
  readonly detalles: unknown;

  constructor(estado: number, codigo: string, mensaje: string, detalles?: unknown) {
    super(mensaje);
    this.name = "ErrorApi";
    this.estado = estado;
    this.codigo = codigo;
    this.detalles = detalles;
  }
}

type AlCaducarSesion = () => void;
let alCaducarSesion: AlCaducarSesion | null = null;

/**
 * Registra qué hacer cuando el servidor responde `sin_sesion` (la sesión caducó): se avisa
 * desde cualquier petición, sea consulta o acción, y devuelve cómo dejar de escuchar.
 */
export function alCaducarLaSesion(manejador: AlCaducarSesion): () => void {
  alCaducarSesion = manejador;
  return () => {
    if (alCaducarSesion === manejador) alCaducarSesion = null;
  };
}

interface Opciones {
  cuerpo?: unknown;
  cabeceras?: Record<string, string>;
}

async function pedir<T>(metodo: string, ruta: string, opciones: Opciones = {}): Promise<T> {
  const cabeceras: Record<string, string> = { Accept: "application/json", ...opciones.cabeceras };
  let cuerpo: string | undefined;
  if (opciones.cuerpo !== undefined) {
    cabeceras["Content-Type"] = "application/json";
    cuerpo = JSON.stringify(opciones.cuerpo);
  }
  let respuesta: Response;
  try {
    respuesta = await fetch(ruta, { method: metodo, headers: cabeceras, body: cuerpo });
  } catch {
    throw new ErrorApi(
      0,
      "sin_conexion",
      "No hay conexión con el servidor. Revisa que siga abierto.",
    );
  }
  if (respuesta.status === 204) return undefined as T;
  let datos: unknown = null;
  try {
    datos = await respuesta.json();
  } catch {
    // Cuerpo vacío o no JSON: se informa por el estado.
  }
  if (!respuesta.ok) {
    const error = (datos as { error?: { codigo?: string; mensaje?: string; detalles?: unknown } })
      ?.error;
    if (respuesta.status === 401 && error?.codigo === "sin_sesion") alCaducarSesion?.();
    throw new ErrorApi(
      respuesta.status,
      error?.codigo ?? "interno",
      error?.mensaje ?? "El servidor respondió con un error.",
      error?.detalles,
    );
  }
  return datos as T;
}

const idEnRuta = (id: string) => encodeURIComponent(id);

export const api = {
  config: () => pedir<ConfigVista>("GET", "/api/config"),
  sesion: () => pedir<SesionVista>("GET", "/api/sesion"),
  entrar: (clave: string) =>
    pedir<SesionVista>("POST", "/api/sesion", { cuerpo: esquemaSesion.parse({ clave }) }),
  salir: () => pedir<SesionVista>("DELETE", "/api/sesion"),
  episodios: () => pedir<{ episodios: EpisodioVista[] }>("GET", "/api/episodios"),
  episodio: (id: string) => pedir<EpisodioVista>("GET", `/api/episodios/${idEnRuta(id)}`),
  editar: (id: string, cuerpo: CuerpoEditarEpisodio) =>
    pedir<ResultadoEdicion>("PUT", `/api/episodios/${idEnRuta(id)}`, {
      cuerpo: esquemaEditarEpisodio.parse(cuerpo),
    }),
  aprobar: (id: string, cuerpo: CuerpoAprobar) =>
    pedir<EpisodioVista>("POST", `/api/episodios/${idEnRuta(id)}/aprobar`, {
      cuerpo: esquemaAprobar.parse(cuerpo),
    }),
  marcar: (id: string, red: Red, cuerpo: CuerpoMarcar) =>
    pedir<EpisodioVista>("POST", `/api/episodios/${idEnRuta(id)}/redes/${red}/marcar`, {
      cuerpo: esquemaMarcar.parse(cuerpo),
    }),
  restablecer: (id: string, red: Red) =>
    pedir<EpisodioVista>("POST", `/api/episodios/${idEnRuta(id)}/redes/${red}/restablecer`, {
      cuerpo: esquemaRestablecer.parse({ confirmado: true }),
    }),
  eliminarEpisodio: (id: string) =>
    pedir<{ id: string; numero: number }>("POST", `/api/episodios/${idEnRuta(id)}/eliminar`, {
      cuerpo: esquemaEliminarEpisodio.parse({ confirmado: true }),
    }),
  simular: (id: string, cuerpo: CuerpoSimular) =>
    pedir<ResultadoSimulacion>("POST", `/api/episodios/${idEnRuta(id)}/simular`, {
      cuerpo: esquemaSimular.parse(cuerpo),
    }),
  publicar: (id: string, cuerpo: CuerpoPublicar, claveIdempotencia: string) =>
    pedir<ResultadoPublicar>("POST", `/api/episodios/${idEnRuta(id)}/publicar`, {
      cuerpo: esquemaPublicar.parse(cuerpo),
      cabeceras: { "Idempotency-Key": claveIdempotencia },
    }),
  trabajosAbiertos: () => pedir<{ trabajos: Trabajo[] }>("GET", "/api/trabajos?abiertos=1"),
  trabajos: () => pedir<{ trabajos: Trabajo[] }>("GET", "/api/trabajos"),
  descubrimiento: () => pedir<Descubrimiento>("GET", "/api/descubrimiento"),
  crearEpisodio: (cuerpo: CuerpoCrearEpisodio) =>
    pedir<EpisodioVista>("POST", "/api/episodios", { cuerpo: esquemaCrearEpisodio.parse(cuerpo) }),
  resumen: () => pedir<Resumen>("GET", "/api/resumen"),
  descartarAlerta: (clave: string) =>
    pedir<undefined>("POST", "/api/alertas/descartar", {
      cuerpo: esquemaDescartarAlerta.parse({ clave }),
    }),
  reprogramarSimular: (cuerpo: CuerpoReprogramarSimular) =>
    pedir<PlanReprogramacion>("POST", "/api/reprogramar/simular", {
      cuerpo: esquemaReprogramarSimular.parse(cuerpo),
    }),
  reprogramar: (cuerpo: CuerpoReprogramar) =>
    pedir<PlanReprogramacion>("POST", "/api/reprogramar", {
      cuerpo: esquemaReprogramar.parse(cuerpo),
    }),
  bitacora: (filtro: { cursor?: number; episodio?: string; evento?: string; limite?: number }) => {
    const consulta = new URLSearchParams();
    for (const [nombre, valor] of Object.entries(filtro)) {
      if (valor !== undefined && valor !== "") consulta.set(nombre, String(valor));
    }
    const texto = consulta.toString();
    return pedir<PaginaBitacora>("GET", `/api/bitacora${texto ? `?${texto}` : ""}`);
  },
  conexiones: () => pedir<{ redes: Conexion[]; zernio: ConexionZernio }>("GET", "/api/conexiones"),
  comprobarConexiones: () =>
    pedir<{ redes: Conexion[]; zernio: ConexionZernio }>("POST", "/api/conexiones/comprobar", {
      cuerpo: esquemaVacio.parse({}),
    }),
  sincronizarLista: () =>
    pedir<ResultadoSincronizar>("POST", "/api/lista", { cuerpo: esquemaVacio.parse({}) }),
  entrantes: () => pedir<ListaEntrantes>("GET", "/api/entrantes"),
  aceptarEntrante: (id: string, cuerpo: CuerpoAceptarEntrante) =>
    pedir<ResultadoAceptar>("POST", `/api/entrantes/${idEnRuta(id)}/aceptar`, {
      cuerpo: esquemaAceptarEntrante.parse(cuerpo),
    }),
  devolverEntrante: (id: string, cuerpo: CuerpoDevolverEntrante) =>
    pedir<unknown>("POST", `/api/entrantes/${idEnRuta(id)}/devolver`, {
      cuerpo: esquemaDevolverEntrante.parse(cuerpo),
    }),
  aceptarLote: (ids: string[]) =>
    pedir<ResultadoLote>("POST", "/api/entrantes/aceptar-lote", {
      cuerpo: esquemaAceptarLote.parse({ ids }),
    }),
  metricas: (dias: RangoDias) => pedir<PanelMetricas>("GET", `/api/metricas?dias=${dias}`),
  actualizarMetricas: (red?: Red) =>
    pedir<ResultadoActualizarMetricas>("POST", "/api/metricas/actualizar", {
      cuerpo: red ? { red } : {},
    }),
  externos: () => pedir<VistaExternos>("GET", "/api/metricas/externos"),
  sincronizarExternos: (red?: RedExterna) =>
    pedir<ResultadoSincronizarExternos>("POST", "/api/metricas/externos/sincronizar", {
      cuerpo: esquemaSincronizarExternos.parse(red ? { red } : {}),
    }),
  vincularExterno: (cuerpo: CuerpoVincularExterno) =>
    pedir<ResultadoVincularExterno>("POST", "/api/metricas/externos/vincular", {
      cuerpo: esquemaVincularExterno.parse(cuerpo),
    }),
  mejoresHoras: () => pedir<{ redes: MejoresHorasRed[] }>("GET", "/api/metricas/mejores-horas"),
  comentarios: (filtro: FiltroComentarios = {}) => {
    const consulta = new URLSearchParams();
    if (filtro.episodioId) consulta.set("episodio", filtro.episodioId);
    if (filtro.red) consulta.set("red", filtro.red);
    if (filtro.sinResponder) consulta.set("sinResponder", "1");
    const texto = consulta.toString();
    return pedir<BandejaComentarios>("GET", `/api/comentarios${texto ? `?${texto}` : ""}`);
  },
  contadoresComentarios: () =>
    pedir<{ noLeidos: number; sinResponder: number }>("GET", "/api/comentarios/contadores"),
  marcarComentariosLeidos: (ids?: string[]) =>
    pedir<undefined>("POST", "/api/comentarios/leidos", {
      cuerpo: esquemaMarcarLeidos.parse(ids ? { ids } : {}),
    }),
  /** Acción PÚBLICA: solo se llama desde el diálogo de confirmación. */
  responderComentario: (id: string, cuerpo: CuerpoResponderComentario) =>
    pedir<Comentario>("POST", `/api/comentarios/${idEnRuta(id)}/responder`, {
      cuerpo: esquemaResponderComentario.parse(cuerpo),
    }),
  embudo: () => pedir<EmbudoVista>("GET", "/api/embudo"),
  /** «Buscar ahora»: solo lee content-creator y trae lo nuevo a v2. */
  buscarNuevos: () =>
    pedir<ResultadoEscaneo>("POST", "/api/escaner/buscar", { cuerpo: esquemaVacio.parse({}) }),
  importacion: () => pedir<PlanImportacionVista>("GET", "/api/importacion"),
  importar: (digest: string) =>
    pedir<ResultadoImportacion>("POST", "/api/importacion", {
      cuerpo: esquemaImportar.parse({ digest }),
    }),
};

/** UUID v4 sin `crypto.randomUUID` (no existe en HTTP de la red local, que no es contexto seguro). */
export function nuevoUuid(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function mensajeDeError(error: unknown): string {
  return error instanceof Error ? error.message : "Ocurrió un error inesperado.";
}
