/** Aritmética del calendario mensual en CDMX. Todo puro: nada lee el reloj ni el navegador. */
import { diaCdmx, instante, sumarDias, ZONA } from "../../compartido/fechas.ts";
import { REDES, type Red } from "../../compartido/redes.ts";
import type { EpisodioVista } from "../api/tipos.ts";

/** `AAAA-MM`. */
export type Mes = string;

export const DIAS_SEMANA = ["lun", "mar", "mié", "jue", "vie", "sáb", "dom"] as const;
const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
] as const;

const PATRON_MES = /^(\d{4})-(0[1-9]|1[0-2])$/;
const PATRON_DIA = /^\d{4}-\d\d-\d\d$/;

/** Años que admite el calendario: fuera de ellos la aritmética de fechas deja de ser fiable. */
export const ANIO_MINIMO = 2000;
export const ANIO_MAXIMO = 2100;

export const esMes = (valor: string): boolean => {
  const coincide = PATRON_MES.exec(valor);
  if (!coincide) return false;
  const anio = Number(coincide[1]);
  return anio >= ANIO_MINIMO && anio <= ANIO_MAXIMO;
};

export const mesDe = (dia: string): Mes => dia.slice(0, 7);

export const mesActual = (ahora: Date): Mes => mesDe(diaCdmx(ahora));

function partes(mes: Mes): { anio: number; mes: number } {
  const [, anio = "0", numero = "1"] = PATRON_MES.exec(mes) ?? [];
  return { anio: Number(anio), mes: Number(numero) };
}

export function sumarMeses(mes: Mes, cantidad: number): Mes {
  const { anio, mes: numero } = partes(mes);
  const total = anio * 12 + (numero - 1) + cantidad;
  const nuevoAnio = Math.floor(total / 12);
  return `${String(nuevoAnio).padStart(4, "0")}-${String((total % 12) + 1).padStart(2, "0")}`;
}

export function nombreMes(mes: Mes): string {
  const { anio, mes: numero } = partes(mes);
  return `${MESES[numero - 1]} de ${anio}`;
}

/** 0 = lunes … 6 = domingo. */
export function diaDeSemana(dia: string): number {
  return (new Date(`${dia}T00:00:00Z`).getUTCDay() + 6) % 7;
}

/** Semanas completas (lunes a domingo) que cubren el mes; los días de relleno son de los meses vecinos. */
export function semanasDelMes(mes: Mes): string[][] {
  const primero = `${mes}-01`;
  const ultimo = sumarDias(`${sumarMeses(mes, 1)}-01`, -1);
  const inicio = sumarDias(primero, -diaDeSemana(primero));
  const fin = sumarDias(ultimo, 6 - diaDeSemana(ultimo));
  const semanas: string[][] = [];
  for (let dia = inicio; dia <= fin; dia = sumarDias(dia, 7)) {
    semanas.push(Array.from({ length: 7 }, (_, indice) => sumarDias(dia, indice)));
  }
  return semanas;
}

/** «vie 11 ene». */
export function etiquetaDia(dia: string): string {
  const [, , mes = "1", numero = "1"] = /^(\d{4})-(\d\d)-(\d\d)$/.exec(dia) ?? [];
  const abreviado = (MESES[Number(mes) - 1] ?? "").slice(0, 3);
  return `${DIAS_SEMANA[diaDeSemana(dia)]} ${Number(numero)} ${abreviado}`;
}

/** «11 ene» (sin día de la semana). */
export function etiquetaDiaCorta(dia: string): string {
  return etiquetaDia(dia).split(" ").slice(1).join(" ");
}

const formatoHora = new Intl.DateTimeFormat("es-MX", {
  timeZone: ZONA,
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** «15:00», en CDMX. */
export const horaCdmx = (fechaHora: string): string => formatoHora.format(new Date(fechaHora));

export interface ChipDia {
  episodioId: string;
  numero: number;
  dia: string;
  /** La más temprana de las redes del chip. */
  fechaHora: string;
  /** Las redes del episodio que salen ese día. */
  redes: Red[];
}

/**
 * Un chip por episodio y día. Si una red tiene su propia fecha, el episodio aparece también en
 * ese otro día con solo esa red.
 */
export function chipsPorDia(
  episodios: readonly EpisodioVista[],
  redes: readonly Red[] = REDES,
): Map<string, ChipDia[]> {
  const mapa = new Map<string, ChipDia[]>();
  for (const episodio of episodios) {
    const porDia = new Map<string, ChipDia>();
    for (const red of redes) {
      const fechaHora = episodio.redes[red].fechaEfectiva;
      if (!PATRON_DIA.test(fechaHora.slice(0, 10))) continue;
      const dia = diaCdmx(fechaHora);
      const chip = porDia.get(dia);
      if (chip) {
        chip.redes.push(red);
        if (instante(fechaHora) < instante(chip.fechaHora)) chip.fechaHora = fechaHora;
      } else {
        porDia.set(dia, {
          episodioId: episodio.id,
          numero: episodio.numero,
          dia,
          fechaHora,
          redes: [red],
        });
      }
    }
    for (const chip of porDia.values()) {
      mapa.set(chip.dia, [...(mapa.get(chip.dia) ?? []), chip]);
    }
  }
  for (const chips of mapa.values()) {
    chips.sort((a, b) => instante(a.fechaHora) - instante(b.fechaHora) || a.numero - b.numero);
  }
  return mapa;
}
