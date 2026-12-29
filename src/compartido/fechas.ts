export const ZONA = "America/Mexico_City";
/** CDMX no tiene horario de verano: al guardar se usa siempre este desfase. */
export const DESFASE = "-06:00";

const PATRON_FECHA_HORA = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):00-06:00$/;
const MS_POR_DIA = 86_400_000;

/** Formato exacto y fecha real: se comprueba ida y vuelta porque `Date` acepta el 30 de febrero. */
export function esFechaHora(valor: string): boolean {
  const partes = PATRON_FECHA_HORA.exec(valor);
  if (!partes) return false;
  const [, anio, mes, dia, hora, minuto] = partes.map(Number) as [
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const fecha = new Date(Date.UTC(anio, mes - 1, dia, hora, minuto));
  return (
    fecha.getUTCFullYear() === anio &&
    fecha.getUTCMonth() === mes - 1 &&
    fecha.getUTCDate() === dia &&
    fecha.getUTCHours() === hora &&
    fecha.getUTCMinutes() === minuto
  );
}

export function instante(fechaHora: string): number {
  return Date.parse(fechaHora);
}

const formatoDia = new Intl.DateTimeFormat("en-CA", {
  timeZone: ZONA,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Día natural en CDMX, `AAAA-MM-DD`. */
export function diaCdmx(momento: Date | string): string {
  return formatoDia.format(typeof momento === "string" ? new Date(momento) : momento);
}

/** Suma días a un `AAAA-MM-DD`. */
export function sumarDias(dia: string, dias: number): string {
  return new Date(Date.parse(`${dia}T00:00:00Z`) + dias * MS_POR_DIA).toISOString().slice(0, 10);
}

const formatoVisible = new Intl.DateTimeFormat("es-MX", {
  timeZone: ZONA,
  dateStyle: "medium",
  timeStyle: "short",
});

export function formatearFechaHora(fechaHora: string): string {
  return formatoVisible.format(new Date(fechaHora));
}
