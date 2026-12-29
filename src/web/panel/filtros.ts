/** Filtros y vista del Panel, guardados en la URL (`?vista=&red=&estado=&q=&mes=`). Todo puro. */
import type { EstadoVisible } from "../../compartido/estados.ts";
import { diaCdmx, sumarDias } from "../../compartido/fechas.ts";
import { REDES, type Red } from "../../compartido/redes.ts";
import type { EpisodioVista, Resumen } from "../api/tipos.ts";
import { esMes, etiquetaDiaCorta, type Mes } from "./calendario.ts";

export type Vista = "matriz" | "calendario";

export const ESTADOS_FILTRABLES: readonly EstadoVisible[] = [
  "borrador",
  "aprobado",
  "programado",
  "publicado",
  "subiendo",
  "revisar",
  "por_confirmar",
  "en_buzon",
  "fallo",
  "vencido",
  "error",
];

export interface Filtros {
  vista: Vista;
  red: Red | null;
  estado: EstadoVisible | null;
  q: string;
  /** `null` = el mes actual. */
  mes: Mes | null;
}

export const FILTROS_VACIOS: Filtros = {
  vista: "matriz",
  red: null,
  estado: null,
  q: "",
  mes: null,
};

/** Un valor desconocido en la URL se ignora: nunca rompe la página. */
export function leerFiltros(params: URLSearchParams): Filtros {
  const red = params.get("red");
  const estado = params.get("estado");
  const mes = params.get("mes");
  return {
    vista: params.get("vista") === "calendario" ? "calendario" : "matriz",
    red: REDES.find((r) => r === red) ?? null,
    estado: ESTADOS_FILTRABLES.find((e) => e === estado) ?? null,
    q: (params.get("q") ?? "").slice(0, 80),
    mes: mes !== null && esMes(mes) ? mes : null,
  };
}

/** Solo lo que difiere del valor por defecto: la URL queda corta. */
export function aParams(filtros: Filtros): URLSearchParams {
  const params = new URLSearchParams();
  if (filtros.vista !== "matriz") params.set("vista", filtros.vista);
  if (filtros.red) params.set("red", filtros.red);
  if (filtros.estado) params.set("estado", filtros.estado);
  if (filtros.q.trim() !== "") params.set("q", filtros.q);
  if (filtros.mes) params.set("mes", filtros.mes);
  return params;
}

export const hayFiltros = (filtros: Filtros): boolean =>
  filtros.red !== null || filtros.estado !== null || filtros.q.trim() !== "";

/** Con filtro de red solo se muestra esa red. */
export const redesVisibles = (filtros: Filtros): readonly Red[] =>
  filtros.red ? [filtros.red] : REDES;

export function filtrarEpisodios(
  episodios: readonly EpisodioVista[],
  filtros: Filtros,
): EpisodioVista[] {
  const termino = filtros.q.trim().toLowerCase();
  const redes = redesVisibles(filtros);
  return episodios.filter(
    (episodio) =>
      (termino === "" || episodio.id.toLowerCase().includes(termino)) &&
      (filtros.estado === null ||
        redes.some((r) => episodio.redes[r].estadoVisible === filtros.estado)),
  );
}

/** Cronológico: por la fecha del episodio y, a igual fecha, por número. */
export function ordenCronologico(episodios: readonly EpisodioVista[]): EpisodioVista[] {
  return episodios.toSorted(
    (a, b) => Date.parse(a.fechaHora) - Date.parse(b.fechaHora) || a.numero - b.numero,
  );
}

/** «3 por confirmar · 2 problemas · contenido hasta el 25 dic». */
export function fraseDeSituacion(resumen: Resumen, episodios: readonly EpisodioVista[]): string {
  if (episodios.length === 0) return "Aún no hay episodios";
  const total = (campo: "porConfirmar" | "problemas") =>
    REDES.reduce((suma, red) => suma + resumen.kpis[red][campo], 0);
  const porConfirmar = total("porConfirmar");
  const problemas = total("problemas");
  const partes: string[] = [];
  if (porConfirmar > 0) partes.push(`${porConfirmar} por confirmar`);
  partes.push(
    problemas === 0
      ? "sin problemas"
      : `${problemas} ${problemas === 1 ? "problema" : "problemas"}`,
  );
  const dias = episodios.flatMap((e) => REDES.map((r) => diaCdmx(e.redes[r].fechaEfectiva)));
  const ultimo = dias.sort().at(-1);
  if (ultimo) partes.push(`contenido hasta el ${etiquetaDiaCorta(ultimo)}`);
  const frase = partes.join(" · ");
  return frase.charAt(0).toUpperCase() + frase.slice(1);
}

export type FilaMatriz =
  | { tipo: "episodio"; episodio: EpisodioVista }
  /** Días seguidos (de `dia` a `hasta`, ambos incluidos) sin publicación en las mismas redes. */
  | { tipo: "hueco"; dia: string; hasta: string; redes: Red[] };

type Hueco = Extract<FilaMatriz, { tipo: "hueco" }>;

/** Los días con hueco, agrupados en tramos: un año sin contenido es una fila, no 365. */
export function tramosDeHuecos(huecos: Resumen["huecos"], redes: readonly Red[]): Hueco[] {
  const porDia = new Map<string, Red[]>();
  for (const { red, dia } of huecos) {
    if (redes.includes(red)) porDia.set(dia, [...(porDia.get(dia) ?? []), red]);
  }
  const tramos: Hueco[] = [];
  for (const dia of [...porDia.keys()].sort()) {
    const reds = REDES.filter((r) => porDia.get(dia)?.includes(r));
    const anterior = tramos.at(-1);
    if (anterior && sumarDias(anterior.hasta, 1) === dia && anterior.redes.join() === reds.join()) {
      anterior.hasta = dia;
    } else {
      tramos.push({ tipo: "hueco", dia, hasta: dia, redes: reds });
    }
  }
  return tramos;
}

/**
 * Las filas de la matriz en orden cronológico, con una fila punteada por cada tramo en que alguna
 * de las `redes` mostradas no tiene publicación. El hueco va después de los episodios de su
 * primer día. Con un filtro de estado o de texto no hay huecos: no son episodios.
 */
export function filasDeMatriz(
  episodios: readonly EpisodioVista[],
  huecos: Resumen["huecos"],
  redes: readonly Red[],
  conHuecos: boolean,
): FilaMatriz[] {
  const tramos = conHuecos ? tramosDeHuecos(huecos, redes) : [];
  const filas: FilaMatriz[] = [];
  let siguiente = 0;
  for (const episodio of ordenCronologico(episodios)) {
    const dia = diaCdmx(episodio.fechaHora);
    while (siguiente < tramos.length && (tramos[siguiente] as Hueco).dia < dia) {
      filas.push(tramos[siguiente] as Hueco);
      siguiente += 1;
    }
    filas.push({ tipo: "episodio", episodio });
  }
  filas.push(...tramos.slice(siguiente));
  return filas;
}
