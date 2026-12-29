/** Métricas de las redes: tipos compartidos entre el servidor y la interfaz, y reglas puras. */
import { ZONA } from "./fechas.ts";
import type { Red } from "./redes.ts";

export const CAMPOS_METRICA = [
  "vistas",
  "alcance",
  "impresiones",
  "meGusta",
  "comentarios",
  "compartidos",
  "guardados",
] as const;
export type CampoMetrica = (typeof CAMPOS_METRICA)[number];

/** `null`: la red no entrega ese dato (no es lo mismo que cero). */
export type Metricas = Record<CampoMetrica, number | null>;

export const metricasVacias = (): Metricas =>
  Object.fromEntries(CAMPOS_METRICA.map((campo) => [campo, null])) as Metricas;

export const mismasMetricas = (a: Metricas, b: Metricas): boolean =>
  CAMPOS_METRICA.every((campo) => a[campo] === b[campo]);

/** Suma ignorando los `null`; sigue en `null` si ninguno aportó el campo. */
export function sumarMetricas(lista: readonly Metricas[]): Metricas {
  const total = metricasVacias();
  for (const metricas of lista) {
    for (const campo of CAMPOS_METRICA) {
      const valor = metricas[campo];
      if (valor !== null) total[campo] = (total[campo] ?? 0) + valor;
    }
  }
  return total;
}

/** Me gusta, comentarios, compartidos y guardados (lo que Zernio llama «engagement»). */
export function interacciones(metricas: Metricas): number {
  return (
    (metricas.meGusta ?? 0) +
    (metricas.comentarios ?? 0) +
    (metricas.compartidos ?? 0) +
    (metricas.guardados ?? 0)
  );
}

/**
 * - `ok`: hay lecturas.
 * - `pendiente`: la red aún no entrega números de ese post.
 * - `sin_permiso`: falta credencial, permiso o plan; no se reintenta cada minuto.
 * - `error`: fallo pasajero (red caída, 5xx); se reintenta más tarde.
 */
export type EstadoLectura = "ok" | "pendiente" | "sin_permiso" | "error";

export interface LecturaMetricas {
  episodioId: string;
  red: Red;
  /** ISO UTC. */
  leidoEn: string;
  metricas: Metricas;
}

/** Resultado de forzar la relectura de métricas desde Analytics. */
export interface ResultadoActualizarMetricas {
  /** Publicaciones consultadas en esta pasada. */
  lecturas: number;
  modo: "desactivada" | "simulador" | "real";
}

export interface EstadoMetricasRed {
  episodioId: string;
  red: Red;
  estado: EstadoLectura;
  mensaje: string | null;
  /** ISO UTC del último intento, con o sin resultado nuevo. */
  intentadoEn: string;
}

/** Franja de la semana en la zona del usuario. `dia`: 0 = lunes … 6 = domingo. */
export interface Franja {
  dia: number;
  hora: number;
  /** Interacciones promedio por publicación. */
  promedio: number;
  publicaciones: number;
}

export const DIAS_SEMANA = [
  "lunes",
  "martes",
  "miércoles",
  "jueves",
  "viernes",
  "sábado",
  "domingo",
] as const;

export const etiquetaFranja = (franja: Pick<Franja, "dia" | "hora">): string =>
  `${DIAS_SEMANA[franja.dia] ?? "?"} ${String(franja.hora).padStart(2, "0")}:00`;

/** Publicaciones medidas que hacen falta por red antes de recomendar una hora. */
export const MINIMO_PUBLICACIONES_MEDIDAS = 10;

export interface MejoresHorasRed {
  red: Red;
  /** Publicaciones con al menos una lectura. */
  medidas: number;
  minimo: number;
  /** `insuficiente`: no se recomienda nada. */
  estado: "suficiente" | "insuficiente";
  /** Mejores franjas con los datos propios, de mejor a peor (máx. 3). */
  propias: Franja[];
  /** Lo que dice Zernio (ya en la zona local), o `null` si no se consultó o falló. */
  zernio: Franja[] | null;
  /** Alguna de las mejores franjas propias también está entre las de Zernio. */
  coinciden: boolean;
}

const formatoSemana = new Intl.DateTimeFormat("en-US", {
  timeZone: ZONA,
  weekday: "short",
  hour: "2-digit",
  hourCycle: "h23",
});
const ORDEN_SEMANA = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** Día (0 = lunes) y hora de un instante en la zona del usuario. */
export function diaYHoraLocal(momento: Date): { dia: number; hora: number } {
  const partes = formatoSemana.formatToParts(momento);
  const dia = ORDEN_SEMANA.indexOf(partes.find((p) => p.type === "weekday")?.value ?? "");
  const hora = Number(partes.find((p) => p.type === "hour")?.value ?? 0);
  return { dia: Math.max(dia, 0), hora: hora % 24 };
}

/** Lunes 5 de enero de 2026, 00:00 UTC: sirve de referencia para pasar franjas UTC a la zona local. */
const LUNES_REFERENCIA = Date.UTC(2026, 0, 5);

/** Franja semanal en UTC (`dia`: 0 = lunes) a la zona local. */
export function franjaUtcALocal(diaUtc: number, horaUtc: number): { dia: number; hora: number } {
  return diaYHoraLocal(new Date(LUNES_REFERENCIA + (diaUtc * 24 + horaUtc) * 3_600_000));
}

/** Mejores `limite` franjas de una lista (más interacciones por publicación; empate: más datos). */
export function mejoresFranjas(franjas: readonly Franja[], limite = 3): Franja[] {
  return franjas
    .toSorted(
      (a, b) =>
        b.promedio - a.promedio ||
        b.publicaciones - a.publicaciones ||
        a.dia - b.dia ||
        a.hora - b.hora,
    )
    .slice(0, limite);
}

/** Une las franjas que caen en la misma hora local tras convertirlas (promedio ponderado). */
export function agruparFranjas(franjas: readonly Franja[]): Franja[] {
  const grupos = new Map<string, Franja>();
  for (const f of franjas) {
    const clave = `${f.dia}:${f.hora}`;
    const previa = grupos.get(clave);
    if (!previa) {
      grupos.set(clave, { ...f });
      continue;
    }
    const publicaciones = previa.publicaciones + f.publicaciones;
    previa.promedio =
      publicaciones === 0
        ? 0
        : (previa.promedio * previa.publicaciones + f.promedio * f.publicaciones) / publicaciones;
    previa.publicaciones = publicaciones;
  }
  return [...grupos.values()];
}

/** Un día (CDMX) de la tendencia: valores acumulados al final de ese día. */
export interface PuntoSerie {
  dia: string;
  vistas: number;
  meGusta: number;
  comentarios: number;
  compartidos: number;
}

export interface RedMetricas {
  red: Red;
  /** Publicaciones en estado `publicado`. */
  publicadas: number;
  /** De ellas, las que ya tienen alguna lectura. */
  medidas: number;
  /** Medidas que no entran en la ganancia: su primera lectura es posterior al inicio del rango. */
  excluidas: number;
  estado: "ok" | "sin_datos" | "sin_permiso" | "error";
  mensaje: string | null;
  /** Suma de lo acumulado hasta ahora. */
  total: Metricas;
  /** Lo que subió dentro del rango. */
  ganancia: Metricas;
  serie: PuntoSerie[];
}

export interface RedDeEpisodio {
  red: Red;
  estado: EstadoLectura | "sin_datos";
  mensaje: string | null;
  leidoEn: string | null;
  metricas: Metricas | null;
}

export interface FilaEpisodioMetricas {
  episodioId: string;
  numero: number;
  redes: RedDeEpisodio[];
  mejorRed: Red | null;
}

export const RANGOS_DIAS = [7, 30, 90] as const;
export type RangoDias = (typeof RANGOS_DIAS)[number];

export interface PanelMetricas {
  dias: RangoDias;
  desde: string;
  hasta: string;
  redes: RedMetricas[];
  episodios: FilaEpisodioMetricas[];
}
