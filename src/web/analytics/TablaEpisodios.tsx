import { Link } from "react-router";
import { formatearFechaHora } from "../../compartido/fechas.ts";
import { NOMBRES_RED } from "../../compartido/redes.ts";
import type { FilaEpisodioMetricas, RedDeEpisodio } from "../api/tipos.ts";
import { IconoRed } from "../ui/IconoRed.tsx";
import { numero } from "./tendencia.ts";

function Celda({ celda, mejor }: { celda: RedDeEpisodio; mejor: boolean }) {
  const { metricas } = celda;
  return (
    <li className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 py-0.5">
      <span className="flex min-w-24 items-center gap-1 text-xs font-medium">
        <IconoRed red={celda.red} tamano={12} />
        {NOMBRES_RED[celda.red]}
        {mejor ? <span className="rounded-sm bg-elevada px-1 text-acento">mejor</span> : null}
      </span>
      {metricas ? (
        <span className="text-xs tabular-nums">
          {numero(metricas.vistas)} vistas · {numero(metricas.meGusta)} me gusta ·{" "}
          {numero(metricas.comentarios)} comentarios · {numero(metricas.compartidos)} compartidos
          {celda.leidoEn ? (
            <span className="text-secundario"> · leído {formatearFechaHora(celda.leidoEn)}</span>
          ) : null}
        </span>
      ) : celda.estado === "sin_permiso" ? (
        <span className="text-xs font-medium text-problema">
          Sin permiso{celda.mensaje ? `: ${celda.mensaje}` : "."}
        </span>
      ) : celda.estado === "error" ? (
        <span className="text-xs text-atencion">
          No se pudo leer{celda.mensaje ? `: ${celda.mensaje}` : "."} Se reintenta más tarde.
        </span>
      ) : (
        <span className="text-xs text-secundario">Sin datos todavía.</span>
      )}
    </li>
  );
}

/** Una fila por episodio con lo medido en cada red y la que mejor le fue. */
export function TablaEpisodios({ filas }: { filas: readonly FilaEpisodioMetricas[] }) {
  return (
    <div className="overflow-x-auto rounded-md border border-borde bg-superficie">
      <table className="w-full min-w-[32rem] text-left text-sm">
        <caption className="sr-only">Métricas por episodio y red</caption>
        <thead className="border-b border-borde text-xs text-secundario">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">
              Episodio
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Redes
            </th>
            <th scope="col" className="px-3 py-2 font-medium">
              Mejor red
            </th>
          </tr>
        </thead>
        <tbody>
          {filas.map((fila) => (
            <tr key={fila.episodioId} className="border-b border-borde align-top last:border-b-0">
              <th scope="row" className="px-3 py-2 font-medium">
                <Link
                  to={`/estudio/${encodeURIComponent(fila.episodioId)}`}
                  className="inline-flex min-h-11 items-center text-acento underline md:min-h-0"
                >
                  {fila.episodioId}
                </Link>
              </th>
              <td className="px-3 py-2">
                <ul>
                  {fila.redes.map((celda) => (
                    <Celda key={celda.red} celda={celda} mejor={fila.mejorRed === celda.red} />
                  ))}
                </ul>
              </td>
              <td className="px-3 py-2 text-xs">
                {fila.mejorRed ? (
                  <span className="inline-flex items-center gap-1 font-medium">
                    <IconoRed red={fila.mejorRed} tamano={12} />
                    {NOMBRES_RED[fila.mejorRed]}
                  </span>
                ) : (
                  <span className="text-secundario">—</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
