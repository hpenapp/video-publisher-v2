import { formatearFechaHora } from "../../compartido/fechas.ts";
import type { PuntoSerie, RangoDias } from "../api/tipos.ts";
import { CAMPOS_TARJETA, numero, puntosDeLinea, type totalesDe } from "./tendencia.ts";

const ANCHO = 120;
const ALTO = 32;

/** Línea simple del acumulado al cierre de cada día; el texto accesible da el principio y el fin. */
function Linea({ valores, etiqueta }: { valores: readonly number[]; etiqueta: string }) {
  return (
    <svg
      viewBox={`0 0 ${ANCHO} ${ALTO}`}
      className="h-8 w-full text-acento"
      role="img"
      aria-label={etiqueta}
      preserveAspectRatio="none"
    >
      <title>{etiqueta}</title>
      <polyline
        points={puntosDeLinea(valores, ANCHO, ALTO)}
        fill="none"
        stroke="currentColor"
        strokeWidth={2}
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

interface Props {
  dias: RangoDias;
  totales: ReturnType<typeof totalesDe>;
  serie: readonly PuntoSerie[];
  /** Publicaciones medidas que no entran en la ganancia (primera lectura dentro del rango). */
  excluidas?: number;
}

/** Ganancia dentro del rango (lo que importa), total acumulado y tendencia de cada cifra. */
export function Tarjetas({ dias, totales, serie, excluidas = 0 }: Props) {
  return (
    <>
      <ul
        className="grid grid-cols-2 gap-2 xl:grid-cols-4"
        aria-label={`Resumen de los últimos ${dias} días`}
      >
        {CAMPOS_TARJETA.map(({ campo, etiqueta }) => {
          const valores = serie.map((punto) => punto[campo]);
          const primero = valores[0] ?? 0;
          const ultimo = valores.at(-1) ?? 0;
          const inicio = serie[0]
            ? formatearFechaHora(`${serie[0].dia}T12:00:00-06:00`).split(",")[0]
            : "";
          return (
            <li
              key={campo}
              className="flex flex-col gap-1 rounded-md border border-borde bg-superficie p-3"
            >
              <span className="text-xs font-medium text-secundario">{etiqueta}</span>
              <span className="text-xl font-semibold tabular-nums">
                {totales.ganancia[campo] === null ? "—" : `+${numero(totales.ganancia[campo])}`}
              </span>
              <span className="text-xs text-secundario">en {dias} días</span>
              <Linea
                valores={valores}
                etiqueta={`${etiqueta}, acumulado: ${numero(primero)} el ${inicio} y ${numero(ultimo)} hoy`}
              />
              <span className="text-xs text-secundario tabular-nums">
                Acumulado: {numero(totales.total[campo])}
              </span>
            </li>
          );
        })}
      </ul>
      {excluidas > 0 ? (
        <p className="text-xs text-secundario">
          La ganancia no incluye {excluidas}{" "}
          {excluidas === 1 ? "publicación leída" : "publicaciones leídas"} por primera vez dentro
          del rango: su acumulado cuenta desde su primera lectura.
        </p>
      ) : null}
    </>
  );
}
