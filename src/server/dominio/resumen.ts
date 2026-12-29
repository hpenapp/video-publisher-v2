/** KPIs, huecos y alertas (plan §4.5). Puro: recibe `ahora`. */
import {
  aprobacionVigente,
  type EstadoVisible,
  estadoVisible,
  fechaEfectiva,
  redesEnPlataforma,
} from "../../compartido/estados.ts";
import { diaCdmx, formatearFechaHora, instante, sumarDias } from "../../compartido/fechas.ts";
import { NOMBRES_RED, REDES, type Red } from "../../compartido/redes.ts";
import type { Episodio, EstadoRed, TrabajoRef } from "../../compartido/tipos.ts";

export interface EntradaEpisodio {
  episodio: Episodio;
  /** `null` si no se pudo calcular porque falta algún medio. */
  huellaActual: string | null;
  trabajos: readonly TrabajoRef[];
  medios: { video: boolean; portada: boolean };
  /** Número de una versión del video más nueva que la usada. */
  versionNueva: number | null;
}

/** Problema con la credencial de una red; lo calcula `casos/alertas.ts`, sin red dentro del dominio. */
export interface CredencialConProblema {
  red: Red;
  tipo: "faltante" | "vencido" | "reconectar" | "sin_permiso";
  /** Ya sin secretos ni rutas. */
  detalle: string;
}

/** Última lectura de vistas de una publicación ya publicada. */
export interface LecturaVistas {
  episodioId: string;
  red: Red;
  /** Fecha efectiva de publicación. */
  fecha: string;
  vistas: number;
}

/** Comentarios sin responder de una publicación. */
export interface ComentariosSinResponder {
  episodioId: string;
  red: Red;
  cantidad: number;
  /** Fecha del más antiguo. */
  masAntiguo: string;
}

export interface EntradaResumen {
  episodios: readonly EntradaEpisodio[];
  conflictosV1?: readonly { episodioId: string; red?: Red }[];
  descartadas?: ReadonlySet<string>;
  credenciales?: readonly CredencialConProblema[];
  vistas?: readonly LecturaVistas[];
  comentarios?: readonly ComentariosSinResponder[];
  /** Un aprobado sin programar avisa si sale en menos de estos días. Por defecto 5. */
  diasListoSinProgramar?: number;
  /** Un comentario sin responder avisa pasadas estas horas. Por defecto 24. */
  horasComentario?: number;
}

export interface KpiRed {
  publicados: number;
  programados: number;
  porConfirmar: number;
  aprobados: number;
  borradores: number;
  problemas: number;
  total: number;
  /** Próxima fecha futura programada. */
  proxima: string | null;
  /** Días consecutivos desde mañana con algo programado o publicado. */
  diasCubiertos: number;
}

export interface Hueco {
  red: Red;
  dia: string;
}

export type CodigoAlerta =
  | "incierto"
  | "fallo"
  | "vencido"
  | "por_confirmar"
  | "proximo_sin_programar"
  | "aprobacion_invalida"
  | "medio_faltante"
  | "version_nueva_video"
  | "conflicto_v1"
  | "remoto_fallo"
  | "hueco_calendario"
  | "credencial"
  | "listo_sin_programar"
  | "caida_vistas"
  | "comentarios_pendientes";

export type Gravedad = "critica" | "atencion" | "info";

export interface Alerta {
  clave: string;
  codigo: CodigoAlerta;
  gravedad: Gravedad;
  titulo: string;
  detalle: string;
  episodioId?: string;
  red?: Red;
}

export interface Resumen {
  kpis: Record<Red, KpiRed>;
  huecos: Hueco[];
  alertas: Alerta[];
}

const ALERTAS: Record<CodigoAlerta, { gravedad: Gravedad; titulo: string }> = {
  incierto: { gravedad: "critica", titulo: "Revisa la plataforma" },
  fallo: { gravedad: "critica", titulo: "La subida falló" },
  aprobacion_invalida: { gravedad: "critica", titulo: "La aprobación ya no vale" },
  medio_faltante: { gravedad: "critica", titulo: "Falta un archivo" },
  vencido: { gravedad: "atencion", titulo: "Fecha vencida" },
  por_confirmar: { gravedad: "atencion", titulo: "Confirma que se publicó" },
  proximo_sin_programar: { gravedad: "atencion", titulo: "Sale pronto y no está programado" },
  conflicto_v1: { gravedad: "atencion", titulo: "Conflicto con v1" },
  version_nueva_video: { gravedad: "info", titulo: "Hay una versión nueva del video" },
  remoto_fallo: { gravedad: "critica", titulo: "Zernio no pudo publicar" },
  hueco_calendario: { gravedad: "atencion", titulo: "Días sin nada programado" },
  credencial: { gravedad: "critica", titulo: "Revisa la conexión de la red" },
  listo_sin_programar: { gravedad: "atencion", titulo: "Aprobado y sin programar" },
  caida_vistas: { gravedad: "atencion", titulo: "Las vistas cayeron" },
  comentarios_pendientes: { gravedad: "atencion", titulo: "Comentarios sin responder" },
};

/** Datos mínimos para no avisar de una caída por ruido. */
export const MINIMO_PREVIOS_CAIDA = 5;
export const MAXIMO_PREVIOS_CAIDA = 10;
export const MINIMO_PROMEDIO_VISTAS = 100;
export const FRACCION_CAIDA = 0.3;
/** La publicación más reciente solo se mide cuando ya tuvo tiempo de acumular vistas. */
export const DIAS_PARA_MEDIR = 3;
const DIAS_AVISO_PREDETERMINADO = 5;
const HORAS_COMENTARIO_PREDETERMINADO = 24;
const MS_DIA = 24 * 60 * 60 * 1000;

const ORDEN_GRAVEDAD: Record<Gravedad, number> = { critica: 0, atencion: 1, info: 2 };
const MS_48_HORAS = 48 * 60 * 60 * 1000;

const ALERTA_POR_ESTADO: Partial<Record<EstadoVisible, CodigoAlerta>> = {
  revisar: "incierto",
  fallo: "fallo",
  vencido: "vencido",
  por_confirmar: "por_confirmar",
};

function crearAlerta(
  codigo: CodigoAlerta,
  donde: { episodioId: string; red?: Red | undefined; fecha: string },
  detalle: string,
): Alerta {
  const { episodioId, red, fecha } = donde;
  return {
    clave: `${codigo}:${episodioId}:${red ?? ""}:${fecha}`,
    codigo,
    ...ALERTAS[codigo],
    detalle,
    episodioId,
    ...(red ? { red } : {}),
  };
}

/** «3:00 p.m.» ya trae punto: no se le pone otro. */
const conPunto = (frase: string) => (frase.endsWith(".") ? frase : `${frase}.`);

function kpiVacio(): KpiRed {
  return {
    publicados: 0,
    programados: 0,
    porConfirmar: 0,
    aprobados: 0,
    borradores: 0,
    problemas: 0,
    total: 0,
    proxima: null,
    diasCubiertos: 0,
  };
}

type CasillaContable =
  | "publicados"
  | "programados"
  | "porConfirmar"
  | "aprobados"
  | "borradores"
  | "problemas";

function casilla(visible: EstadoVisible, estado: EstadoRed): CasillaContable {
  if (visible === "publicado") return "publicados";
  if (visible === "programado") return "programados";
  if (visible === "por_confirmar") return "porConfirmar";
  if (visible === "revisar" || visible === "fallo" || visible === "vencido") return "problemas";
  return estado === "borrador" ? "borradores" : "aprobados";
}

function calcularRed(entrada: EntradaResumen, red: Red, ahora: Date) {
  const kpi = kpiVacio();
  const alertas: Alerta[] = [];
  const cubiertos = new Set<string>();
  const conPublicacion = new Set<string>();

  for (const { episodio, trabajos } of entrada.episodios) {
    const publicacion = episodio.redes[red];
    const fecha = fechaEfectiva(episodio, red);
    const momento = instante(fecha);
    const visible = estadoVisible(publicacion, { fechaEfectiva: fecha, trabajos, ahora });
    const { estado } = publicacion;
    const dia = diaCdmx(fecha);

    kpi.total += 1;
    kpi[casilla(visible, estado)] += 1;
    conPublicacion.add(dia);
    if (estado === "programado" || estado === "publicado") cubiertos.add(dia);
    if (
      estado === "programado" &&
      momento >= ahora.getTime() &&
      (kpi.proxima === null || momento < instante(kpi.proxima))
    ) {
      kpi.proxima = fecha;
    }

    const donde = { episodioId: episodio.id, red, fecha };
    const detalle = conPunto(
      `Episodio ${episodio.numero} en ${NOMBRES_RED[red]}, ${formatearFechaHora(fecha)}`,
    );
    let codigo = ALERTA_POR_ESTADO[visible];
    let detalleAlerta = detalle;
    // Un post que ya vive en Zernio y falló o desapareció se distingue de una subida incierta.
    if (
      codigo === "incierto" &&
      estado === "error" &&
      publicacion.idRemoto !== null &&
      (red === "instagram" || red === "tiktok") &&
      /Zernio|ya no existe/i.test(publicacion.ultimoError ?? "")
    ) {
      codigo = "remoto_fallo";
      detalleAlerta = `${detalle} ${publicacion.ultimoError}`;
    }
    if (codigo) alertas.push(crearAlerta(codigo, donde, detalleAlerta));

    const faltan = momento - ahora.getTime();
    const sinProgramar = visible !== "subiendo" && visible !== "revisar" && faltan >= 0;
    if ((estado === "borrador" || estado === "aprobado") && sinProgramar && faltan <= MS_48_HORAS) {
      alertas.push(crearAlerta("proximo_sin_programar", donde, detalle));
    } else if (
      estado === "aprobado" &&
      episodio.aprobacion !== null &&
      sinProgramar &&
      faltan <= (entrada.diasListoSinProgramar ?? DIAS_AVISO_PREDETERMINADO) * MS_DIA
    ) {
      // Lo de menos de 48 h ya lo cubre «proximo_sin_programar».
      alertas.push(crearAlerta("listo_sin_programar", donde, detalle));
    }
  }

  let dia = sumarDias(diaCdmx(ahora), 1);
  while (cubiertos.has(dia)) {
    kpi.diasCubiertos += 1;
    dia = sumarDias(dia, 1);
  }
  return { kpi, alertas, conPublicacion };
}

function alertasDeEpisodio(entrada: EntradaEpisodio): Alerta[] {
  const { episodio, huellaActual, medios, versionNueva } = entrada;
  if (REDES.every((red) => episodio.redes[red].estado === "publicado")) return [];

  const donde = { episodioId: episodio.id, fecha: episodio.fechaHora };
  const nombre = `Episodio ${episodio.numero}`;
  const alertas: Alerta[] = [];
  const faltaPortada = episodio.portada !== null && !medios.portada;

  if (!medios.video || faltaPortada) {
    const que = !medios.video ? "el video" : "la portada";
    alertas.push(crearAlerta("medio_faltante", donde, `${nombre}: no se encuentra ${que}.`));
  }
  if (
    episodio.aprobacion !== null &&
    huellaActual !== null &&
    !aprobacionVigente(episodio, huellaActual)
  ) {
    alertas.push(
      crearAlerta("aprobacion_invalida", donde, `${nombre}: el contenido cambió tras aprobarlo.`),
    );
  }
  if (versionNueva !== null && redesEnPlataforma(episodio).length === 0) {
    alertas.push(
      crearAlerta("version_nueva_video", donde, `${nombre}: existe la versión v${versionNueva}.`),
    );
  }
  return alertas;
}

function alertasDeConflicto(entrada: EntradaResumen): Alerta[] {
  return (entrada.conflictosV1 ?? []).map(({ episodioId, red }) => {
    const episodio = entrada.episodios.find((item) => item.episodio.id === episodioId)?.episodio;
    const fecha = episodio ? (red ? fechaEfectiva(episodio, red) : episodio.fechaHora) : "";
    const lugar = red ? ` en ${NOMBRES_RED[red]}` : "";
    return crearAlerta(
      "conflicto_v1",
      { episodioId, red, fecha },
      `${episodioId}${lugar}: v1 y v2 tienen cambios distintos; se conserva v2.`,
    );
  });
}

function crearAlertaGlobal(
  codigo: CodigoAlerta,
  donde: { episodioId?: string | undefined; red?: Red | undefined; id: string },
  detalle: string,
  gravedad?: Gravedad,
): Alerta {
  const { episodioId, red, id } = donde;
  return {
    clave: `${codigo}:${episodioId ?? ""}:${red ?? ""}:${id}`,
    codigo,
    ...ALERTAS[codigo],
    ...(gravedad ? { gravedad } : {}),
    detalle,
    ...(episodioId ? { episodioId } : {}),
    ...(red ? { red } : {}),
  };
}

const TEXTO_CREDENCIAL = {
  faltante: "Falta una credencial",
  vencido: "Una credencial venció",
  reconectar: "Hay que reconectar la cuenta",
  sin_permiso: "Faltan permisos para medir",
} as const;

function alertasDeCredenciales(entrada: EntradaResumen): Alerta[] {
  return (entrada.credenciales ?? []).map(({ red, tipo, detalle }) => ({
    ...crearAlertaGlobal(
      "credencial",
      { red, id: tipo },
      detalle,
      // Medir sin permiso no impide publicar.
      tipo === "sin_permiso" ? "atencion" : "critica",
    ),
    titulo: `${TEXTO_CREDENCIAL[tipo]}: ${NOMBRES_RED[red]}`,
  }));
}

/**
 * Una sola alerta con el primer día vacío (sin contar hoy) y las redes que no tienen nada ese día;
 * así un calendario vacío no llena el panel con una alerta por red.
 */
function alertasDeHuecos(huecos: readonly Hueco[], hoy: string): Alerta[] {
  const futuros = huecos
    .filter((hueco) => hueco.dia > hoy)
    .toSorted((a, b) => a.dia.localeCompare(b.dia));
  const primero = futuros[0];
  if (!primero) return [];
  const redes = futuros
    .filter((hueco) => hueco.dia === primero.dia)
    .map((hueco) => NOMBRES_RED[hueco.red]);
  const mas = futuros.length - redes.length;
  return [
    crearAlertaGlobal(
      "hueco_calendario",
      { id: primero.dia },
      `El ${primero.dia} no hay nada programado en ${redes.join(", ")}${mas > 0 ? ` (y ${mas} hueco(s) más en los días siguientes)` : ""}.`,
    ),
  ];
}

/** Solo la publicación madura más reciente de cada red, contra el promedio de las anteriores. */
export function alertasDeCaidaVistas(lecturas: readonly LecturaVistas[], ahora: Date): Alerta[] {
  return REDES.flatMap((red) => {
    const maduras = lecturas
      .filter(
        (l) => l.red === red && ahora.getTime() - instante(l.fecha) >= DIAS_PARA_MEDIR * MS_DIA,
      )
      .toSorted((a, b) => instante(a.fecha) - instante(b.fecha));
    const ultima = maduras.at(-1);
    const previas = maduras.slice(-1 - MAXIMO_PREVIOS_CAIDA, -1);
    if (!ultima || previas.length < MINIMO_PREVIOS_CAIDA) return [];
    const promedio = previas.reduce((suma, l) => suma + l.vistas, 0) / previas.length;
    if (promedio < MINIMO_PROMEDIO_VISTAS || ultima.vistas >= promedio * FRACCION_CAIDA) return [];
    return [
      crearAlertaGlobal(
        "caida_vistas",
        { episodioId: ultima.episodioId, red, id: ultima.fecha },
        `${ultima.episodioId} en ${NOMBRES_RED[red]}: ${ultima.vistas} vistas frente a ${Math.round(promedio)} de promedio.`,
      ),
    ];
  });
}

function alertasDeComentarios(entrada: EntradaResumen, ahora: Date): Alerta[] {
  const horas = entrada.horasComentario ?? HORAS_COMENTARIO_PREDETERMINADO;
  return (entrada.comentarios ?? [])
    .filter((c) => c.cantidad > 0 && ahora.getTime() - instante(c.masAntiguo) > horas * 3_600_000)
    .map((c) =>
      crearAlertaGlobal(
        "comentarios_pendientes",
        { episodioId: c.episodioId, red: c.red, id: c.masAntiguo },
        `${c.episodioId} en ${NOMBRES_RED[c.red]}: ${c.cantidad} comentario(s) sin responder desde hace más de ${horas} h.`,
      ),
    );
}

export function calcularResumen(entrada: EntradaResumen, ahora: Date): Resumen {
  const hoy = diaCdmx(ahora);
  const dias = entrada.episodios.flatMap(({ episodio }) =>
    REDES.map((red) => diaCdmx(fechaEfectiva(episodio, red))),
  );
  const ultimoDia = dias.sort().at(-1) ?? "";

  const kpis = {} as Record<Red, KpiRed>;
  const huecos: Hueco[] = [];
  const alertas: Alerta[] = [];

  for (const red of REDES) {
    const resultado = calcularRed(entrada, red, ahora);
    kpis[red] = resultado.kpi;
    alertas.push(...resultado.alertas);
    for (let dia = hoy; dia <= ultimoDia; dia = sumarDias(dia, 1)) {
      if (!resultado.conPublicacion.has(dia)) huecos.push({ red, dia });
    }
  }
  alertas.push(
    ...entrada.episodios.flatMap(alertasDeEpisodio),
    ...alertasDeConflicto(entrada),
    ...alertasDeHuecos(huecos, hoy),
    ...alertasDeCredenciales(entrada),
    ...alertasDeCaidaVistas(entrada.vistas ?? [], ahora),
    ...alertasDeComentarios(entrada, ahora),
  );

  const visibles = alertas
    .filter((alerta) => alerta.gravedad === "critica" || !entrada.descartadas?.has(alerta.clave))
    .sort(
      (a, b) =>
        ORDEN_GRAVEDAD[a.gravedad] - ORDEN_GRAVEDAD[b.gravedad] || a.clave.localeCompare(b.clave),
    );

  return { kpis, huecos, alertas: visibles };
}
