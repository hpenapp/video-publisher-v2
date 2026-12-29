/**
 * Reglas de estado por red (plan §4.4). Funciones puras: reciben el episodio y la acción
 * y devuelven un episodio nuevo o un `ErrorDominio` (sin lanzarlo). Nunca mutan la entrada
 * ni tocan `version`, que es responsabilidad del almacén.
 */
import type { CambiosRed, CuerpoEditarEpisodio } from "./esquemas.ts";
import { esFechaHora, instante } from "./fechas.ts";
import { claveIdempotencia, NOMBRES_RED, REDES, type Red } from "./redes.ts";
import {
  type Episodio,
  ErrorDominio,
  type EstadoRed,
  type EstadoTrabajo,
  type Publicacion,
  type TrabajoRef,
} from "./tipos.ts";
import { validarEpisodio } from "./validacion.ts";

export type EstadoVisible =
  | "subiendo"
  | "revisar"
  | "por_confirmar"
  | "en_buzon"
  | "fallo"
  | "vencido"
  | EstadoRed;

export type Resultado = Episodio | ErrorDominio;

const PROGRESO: readonly EstadoRed[] = ["borrador", "aprobado", "programado", "publicado"];
const ACTIVOS: readonly EstadoTrabajo[] = ["pendiente", "en_curso"];
const ABIERTOS: readonly EstadoTrabajo[] = ["pendiente", "en_curso", "incierto"];

export function estadoEpisodio(episodio: Episodio): EstadoRed {
  const estados = REDES.map((red) => episodio.redes[red].estado);
  if (estados.includes("error")) return "error";
  return PROGRESO.find((estado) => estados.includes(estado)) ?? "borrador";
}

export function enPlataforma(publicacion: Publicacion): boolean {
  return (
    publicacion.estado === "programado" ||
    publicacion.estado === "publicado" ||
    publicacion.estado === "error" ||
    publicacion.idRemoto !== null
  );
}

/** Redes que dejan el episodio entero en solo lectura. */
export function redesEnPlataforma(episodio: Episodio): Red[] {
  return REDES.filter((red) => enPlataforma(episodio.redes[red]));
}

/** Por qué no se puede eliminar el episodio; `null` si se puede. */
export function motivoNoEliminable(
  episodio: Episodio,
  trabajosAbiertos: readonly TrabajoRef[],
): string | null {
  if (trabajosAbiertos.length > 0) {
    return "No se puede eliminar mientras haya una subida en curso o sin confirmar.";
  }
  if (redesEnPlataforma(episodio).length > 0) {
    return "No se puede eliminar un episodio que ya está en alguna red. Restablece primero o consérvalo.";
  }
  return null;
}

export function aprobacionVigente(episodio: Episodio, huellaActual: string | null): boolean {
  return episodio.aprobacion !== null && episodio.aprobacion.huella === huellaActual;
}

export function fechaEfectiva(episodio: Episodio, red: Red): string {
  return episodio.redes[red].fechaHora ?? episodio.fechaHora;
}

export function estadoVisible(
  publicacion: Publicacion,
  contexto: { fechaEfectiva: string; trabajos: readonly TrabajoRef[]; ahora: Date },
): EstadoVisible {
  const propios = contexto.trabajos.filter((trabajo) => trabajo.red === publicacion.red);
  const pasada = instante(contexto.fechaEfectiva) < contexto.ahora.getTime();
  const { estado } = publicacion;

  if (propios.some((trabajo) => ACTIVOS.includes(trabajo.estado))) return "subiendo";
  if (estado === "error" || propios.some((trabajo) => trabajo.estado === "incierto")) {
    return "revisar";
  }
  if (estado === "programado" && pasada) return "por_confirmar";
  if (publicacion.red === "tiktok" && estado === "aprobado" && publicacion.idRemoto !== null) {
    return "en_buzon";
  }
  if (estado === "aprobado" && publicacion.ultimoError !== null) return "fallo";
  if ((estado === "borrador" || estado === "aprobado") && pasada) return "vencido";
  return estado;
}

function bloqueoDeContenido(
  episodio: Episodio,
  trabajos: readonly TrabajoRef[],
): ErrorDominio | null {
  const enUso = redesEnPlataforma(episodio);
  if (enUso.length > 0) {
    const nombres = enUso.map((red) => NOMBRES_RED[red]).join(", ");
    return new ErrorDominio(
      "bloqueado",
      `El episodio es de solo lectura porque ya hay algo en: ${nombres}.`,
      { redes: enUso },
    );
  }
  if (trabajos.some((trabajo) => ABIERTOS.includes(trabajo.estado))) {
    return new ErrorDominio("bloqueado", "Hay subidas abiertas o por revisar en este episodio.");
  }
  return null;
}

function versionObsoleta(): ErrorDominio {
  return new ErrorDominio(
    "version_obsoleta",
    "El episodio cambió mientras lo editabas. Vuelve a cargarlo.",
  );
}

function subidaEnCurso(trabajos: readonly TrabajoRef[], red: Red): ErrorDominio | null {
  const activa = trabajos.some(
    (trabajo) => trabajo.red === red && ACTIVOS.includes(trabajo.estado),
  );
  return activa
    ? new ErrorDominio("bloqueado", `${NOMBRES_RED[red]}: hay una subida en curso.`)
    : null;
}

function conRed(episodio: Episodio, red: Red, cambios: Partial<Publicacion>): Episodio {
  return {
    ...episodio,
    redes: { ...episodio.redes, [red]: { ...episodio.redes[red], ...cambios } },
  };
}

function conTodas(episodio: Episodio, cambios: Partial<Publicacion>): Episodio {
  return REDES.reduce((actual, red) => conRed(actual, red, cambios), episodio);
}

export type AccionEditar = CuerpoEditarEpisodio & {
  /** Hash del archivo de video; obligatorio cuando cambia la ruta del video. */
  videoSha256?: string;
};

const normalizar = (valor: string) => valor.replaceAll("\r\n", "\n");

function mismasEtiquetas(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((valor, indice) => valor === b[indice]);
}

function cambiosDeRed(publicacion: Publicacion, cambios: CambiosRed): Partial<Publicacion> {
  const nuevos: Partial<Publicacion> = {};
  if (cambios.titulo !== undefined) {
    const titulo = cambios.titulo === null ? null : normalizar(cambios.titulo);
    if (titulo !== publicacion.titulo) nuevos.titulo = titulo;
  }
  if (cambios.texto !== undefined) {
    const texto = normalizar(cambios.texto);
    if (texto !== publicacion.texto) nuevos.texto = texto;
  }
  if (cambios.hashtags !== undefined) {
    const hashtags = cambios.hashtags.map(normalizar);
    if (!mismasEtiquetas(hashtags, publicacion.hashtags)) nuevos.hashtags = hashtags;
  }
  if (cambios.fechaHora !== undefined && cambios.fechaHora !== publicacion.fechaHora) {
    nuevos.fechaHora = cambios.fechaHora;
  }
  return nuevos;
}

function datosInvalidos(accion: AccionEditar): ErrorDominio | null {
  const cadenas: string[] = [];
  const fechas: string[] = [];
  if (accion.fechaHora !== undefined) fechas.push(accion.fechaHora);
  for (const red of REDES) {
    const cambios = accion.redes?.[red];
    if (!cambios) continue;
    if (red !== "youtube" && typeof cambios.titulo === "string") {
      return new ErrorDominio("datos_invalidos", `${NOMBRES_RED[red]} no lleva título.`);
    }
    cadenas.push(cambios.titulo ?? "", cambios.texto ?? "", ...(cambios.hashtags ?? []));
    if (typeof cambios.fechaHora === "string") fechas.push(cambios.fechaHora);
  }
  if (!cadenas.every((cadena) => cadena.isWellFormed())) {
    return new ErrorDominio("datos_invalidos", "Hay caracteres Unicode incompletos.");
  }
  if (!fechas.every(esFechaHora)) {
    return new ErrorDominio("datos_invalidos", "Hay una fecha que no es válida.");
  }
  return null;
}

/** Sin cambios reales devuelve el mismo objeto: no invalida ni hay nada que registrar. */
export function editar(
  episodio: Episodio,
  accion: AccionEditar,
  contexto: { trabajosAbiertos: readonly TrabajoRef[] },
): Resultado {
  if (accion.version !== episodio.version) return versionObsoleta();
  const bloqueo = bloqueoDeContenido(episodio, contexto.trabajosAbiertos);
  if (bloqueo) return bloqueo;
  const invalido = datosInvalidos(accion);
  if (invalido) return invalido;

  const cambiaRuta = accion.video !== undefined && accion.video !== episodio.video;
  if (cambiaRuta && accion.videoSha256 === undefined) {
    return new ErrorDominio("datos_invalidos", "Falta la huella del video nuevo.");
  }

  let nuevo = episodio;
  if (accion.fechaHora !== undefined && accion.fechaHora !== episodio.fechaHora) {
    nuevo = { ...nuevo, fechaHora: accion.fechaHora };
  }
  if (accion.madeForKids !== undefined && accion.madeForKids !== episodio.madeForKids) {
    nuevo = { ...nuevo, madeForKids: accion.madeForKids };
  }
  if (accion.aiDisclosure !== undefined && accion.aiDisclosure !== episodio.aiDisclosure) {
    nuevo = { ...nuevo, aiDisclosure: accion.aiDisclosure };
  }
  if (accion.portada !== undefined && accion.portada !== episodio.portada) {
    nuevo = { ...nuevo, portada: accion.portada };
  }
  if (cambiaRuta) nuevo = { ...nuevo, video: accion.video as string };
  if (accion.videoSha256 !== undefined && accion.videoSha256 !== episodio.videoSha256) {
    const videoSha256 = accion.videoSha256;
    nuevo = { ...nuevo, videoSha256 };
    for (const red of REDES) {
      const idempotencyKey = claveIdempotencia(episodio.numero, red, videoSha256);
      nuevo = conRed(nuevo, red, { idempotencyKey });
    }
  }
  for (const red of REDES) {
    const cambios = accion.redes?.[red];
    if (!cambios) continue;
    const efectivos = cambiosDeRed(nuevo.redes[red], cambios);
    if (Object.keys(efectivos).length > 0) nuevo = conRed(nuevo, red, efectivos);
  }

  if (nuevo === episodio) return episodio;
  return conTodas({ ...nuevo, aprobacion: null }, { estado: "borrador", ultimoError: null });
}

export function aprobar(
  episodio: Episodio,
  accion: { version: number; huella: string; textoDelSi: string; por: string },
  contexto: {
    trabajosAbiertos: readonly TrabajoRef[];
    huellaActual: string;
    videoExiste: boolean;
    portadaExiste: boolean;
    /** Hash del archivo recalculado sin caché. */
    sha256Video: string | null;
    ahora: Date;
  },
): Resultado {
  if (accion.version !== episodio.version) return versionObsoleta();
  const bloqueo = bloqueoDeContenido(episodio, contexto.trabajosAbiertos);
  if (bloqueo) return bloqueo;

  const errores = validarEpisodio(episodio).filter((problema) => problema.nivel === "error");
  if (errores.length > 0) {
    return new ErrorDominio("datos_invalidos", "Corrige los problemas antes de aprobar.", errores);
  }
  if (!contexto.videoExiste || (episodio.portada !== null && !contexto.portadaExiste)) {
    return new ErrorDominio("aprobacion_invalida", "Falta el video o la portada en el disco.");
  }
  if (contexto.sha256Video !== episodio.videoSha256) {
    return new ErrorDominio(
      "aprobacion_invalida",
      "El archivo de video cambió: vuelve a seleccionarlo antes de aprobar.",
    );
  }
  if (accion.huella !== contexto.huellaActual) {
    return new ErrorDominio(
      "aprobacion_invalida",
      "Lo que revisaste ya no coincide con el contenido actual.",
    );
  }
  if (!accion.textoDelSi.trim()) {
    return new ErrorDominio("datos_invalidos", "Falta el texto de la aprobación.");
  }
  return conTodas(
    {
      ...episodio,
      aprobacion: {
        por: accion.por,
        fecha: contexto.ahora.toISOString(),
        huella: contexto.huellaActual,
        textoDelSi: accion.textoDelSi,
      },
    },
    { estado: "aprobado" },
  );
}

export interface ContextoRed {
  trabajosAbiertos: readonly TrabajoRef[];
  huellaActual: string | null;
}

const PATRON_URL = /^https?:\/\/\S+$/i;

/** El caso de uso debe pasar además el trabajo `incierto` de esa red a `exito`. */
export function marcar(
  episodio: Episodio,
  accion: { red: Red; estado: "programado" | "publicado"; url?: string | undefined },
  contexto: ContextoRed,
): Resultado {
  const enCurso = subidaEnCurso(contexto.trabajosAbiertos, accion.red);
  if (enCurso) return enCurso;

  const publicacion = episodio.redes[accion.red];
  const sinSubir = publicacion.estado === "borrador" || publicacion.estado === "aprobado";
  if (
    episodio.aprobacion === null ||
    (sinSubir && !aprobacionVigente(episodio, contexto.huellaActual))
  ) {
    return new ErrorDominio("aprobacion_invalida", "El episodio necesita una aprobación vigente.");
  }
  const url = accion.url?.trim() || null;
  if (url !== null && !PATRON_URL.test(url)) {
    return new ErrorDominio("datos_invalidos", "La URL debe empezar con http:// o https://.");
  }
  // La URL es opcional: si no llega, se conserva la que ya tuviera la red.
  return conRed(episodio, accion.red, {
    estado: accion.estado,
    url: url ?? publicacion.url,
    ultimoError: null,
  });
}

/** El caso de uso debe pasar además el trabajo `incierto` de esa red a `descartado`. */
export function restablecer(
  episodio: Episodio,
  accion: { red: Red; confirmado: boolean },
  contexto: ContextoRed,
): Resultado {
  const enCurso = subidaEnCurso(contexto.trabajosAbiertos, accion.red);
  if (enCurso) return enCurso;
  if (!accion.confirmado) {
    return new ErrorDominio("datos_invalidos", "Restablecer requiere confirmación.");
  }
  return conRed(episodio, accion.red, {
    estado: aprobacionVigente(episodio, contexto.huellaActual) ? "aprobado" : "borrador",
    idRemoto: null,
    url: null,
    ultimoError: null,
    nota: null,
    ciclo: episodio.redes[accion.red].ciclo + 1,
  });
}

export type ResultadoTrabajo =
  | {
      tipo: "exito";
      estado: "aprobado" | "programado" | "publicado";
      idRemoto: string;
      url: string | null;
      nota: string | null;
    }
  | { tipo: "fallido"; mensaje: string }
  | { tipo: "incierto"; mensaje: string; idRemoto?: string | undefined };

/** Veredicto de la plataforma sobre un post ya programado (sondeo de Zernio). */
export type VeredictoRemoto =
  | { tipo: "publicado"; url: string | null }
  | { tipo: "error"; mensaje: string };

/** Pasa un `programado` a `publicado` (con enlace) o a `error`. Los mensajes llegan saneados. */
export function aplicarVeredictoRemoto(
  episodio: Episodio,
  red: Red,
  veredicto: VeredictoRemoto,
): Episodio {
  if (veredicto.tipo === "publicado") {
    const actual = episodio.redes[red];
    return conRed(episodio, red, {
      estado: "publicado",
      url: veredicto.url ?? actual.url,
      nota: null,
      ultimoError: null,
    });
  }
  return conRed(episodio, red, { estado: "error", ultimoError: veredicto.mensaje });
}

export const AVISO_INCIERTO = "Revisa la plataforma antes de reintentar.";

/** Efecto del trabajador sobre la publicación (§4.6). Los mensajes llegan ya saneados. */
export function aplicarResultado(
  episodio: Episodio,
  red: Red,
  resultado: ResultadoTrabajo,
): Episodio {
  if (resultado.tipo === "exito") {
    const { estado, idRemoto, url, nota } = resultado;
    return conRed(episodio, red, { estado, idRemoto, url, nota, ultimoError: null });
  }
  if (resultado.tipo === "fallido") {
    return conRed(episodio, red, { ultimoError: resultado.mensaje });
  }
  return conRed(episodio, red, {
    estado: "error",
    idRemoto: resultado.idRemoto ?? episodio.redes[red].idRemoto,
    ultimoError: `${resultado.mensaje} ${AVISO_INCIERTO}`,
  });
}
