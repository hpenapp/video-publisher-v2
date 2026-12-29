import { CalendarX } from "lucide-react";
import { Link } from "react-router";
import { formatearFechaHora } from "../../compartido/fechas.ts";
import { NOMBRES_RED, type Red } from "../../compartido/redes.ts";
import type { EpisodioVista } from "../api/tipos.ts";
import { Boton } from "../ui/Boton.tsx";
import { Casilla } from "../ui/Campo.tsx";
import { IconoRed } from "../ui/IconoRed.tsx";
import { ESTADOS, Insignia } from "../ui/Insignia.tsx";
import { useEsMovil } from "../ui/useMovil.ts";
import { Vacio } from "../ui/Vacio.tsx";
import { etiquetaDia, horaCdmx } from "./calendario.ts";

/** «vie 11 ene» o, si son varios días, «vie 11 ene – mar 15 ene (5 días)». */
export function etiquetaTramo(dia: string, hasta: string): string {
  // El año se dice cuando el tramo cruza de año o no es el actual.
  const anios = [dia.slice(0, 4), hasta.slice(0, 4)];
  const conAnio = anios.some((a) => a !== String(new Date().getFullYear()));
  const con = (d: string) => (conAnio ? `${etiquetaDia(d)} ${d.slice(0, 4)}` : etiquetaDia(d));
  if (dia === hasta) return con(dia);
  const dias = Math.round((Date.parse(hasta) - Date.parse(dia)) / 86_400_000) + 1;
  return `${con(dia)} – ${con(hasta)} (${dias} días)`;
}

import type { FilaMatriz } from "./filtros.ts";

export interface Seleccion {
  ids: ReadonlySet<string>;
  alternar(id: string): void;
}

interface Props {
  filas: readonly FilaMatriz[];
  redes: readonly Red[];
  seleccion: Seleccion | null;
  /** Para salir del estado vacío cuando son los filtros los que no dejan nada. */
  onLimpiar?: (() => void) | undefined;
}

const destino = (episodio: EpisodioVista, red: Red) =>
  `/estudio/${encodeURIComponent(episodio.id)}?red=${red}`;

/** Nombre accesible de una celda: sin él, «Programado 15:00» se repetiría en todas las filas. */
const nombreDeCelda = (episodio: EpisodioVista, red: Red) =>
  `${episodio.id}, ${NOMBRES_RED[red]}: ${ESTADOS[episodio.redes[red].estadoVisible].etiqueta}, ${horaCdmx(episodio.redes[red].fechaEfectiva)}`;

function CasillaEpisodio({
  episodio,
  seleccion,
}: {
  episodio: EpisodioVista;
  seleccion: Seleccion;
}) {
  return (
    <Casilla
      id={`sel-${episodio.id}`}
      etiqueta={<span className="sr-only">Elegir {episodio.id}</span>}
      marcada={seleccion.ids.has(episodio.id)}
      onCambiar={() => seleccion.alternar(episodio.id)}
    />
  );
}

function TablaMatriz({ filas, redes, seleccion }: Props) {
  return (
    <div className="max-h-[70dvh] overflow-auto rounded-md border border-borde">
      <table className="w-full border-separate border-spacing-0 text-sm">
        <caption className="sr-only">Estado de cada episodio en cada red</caption>
        <thead>
          <tr>
            <th
              scope="col"
              className="sticky top-0 left-0 z-20 border-b border-borde bg-superficie px-3 py-2 text-left text-xs font-semibold text-secundario"
            >
              Episodio
            </th>
            {redes.map((red) => (
              <th
                key={red}
                scope="col"
                className="sticky top-0 z-10 border-b border-borde bg-superficie px-3 py-2 text-left text-xs font-semibold text-secundario"
              >
                <span className="inline-flex items-center gap-1.5">
                  <IconoRed red={red} tamano={14} />
                  {NOMBRES_RED[red]}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((fila) =>
            fila.tipo === "episodio" ? (
              <tr key={fila.episodio.id} data-episodio={fila.episodio.id}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-b border-borde bg-superficie px-3 py-2 text-left font-normal"
                >
                  <span className="flex items-center gap-1">
                    {seleccion ? (
                      <CasillaEpisodio episodio={fila.episodio} seleccion={seleccion} />
                    ) : null}
                    <Link
                      to={`/estudio/${encodeURIComponent(fila.episodio.id)}`}
                      className="flex min-w-0 flex-col hover:underline"
                    >
                      <span className="font-medium break-all">{fila.episodio.id}</span>
                      <span className="text-xs text-secundario">
                        {formatearFechaHora(fila.episodio.fechaHora)}
                      </span>
                    </Link>
                  </span>
                </th>
                {redes.map((red) => (
                  <td key={red} className="border-b border-borde p-1">
                    <Link
                      to={destino(fila.episodio, red)}
                      aria-label={nombreDeCelda(fila.episodio, red)}
                      className="flex min-h-8 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-sm px-1 hover:bg-elevada"
                    >
                      <Insignia estado={fila.episodio.redes[red].estadoVisible} />
                      <span className="text-xs text-secundario tabular-nums">
                        {horaCdmx(fila.episodio.redes[red].fechaEfectiva)}
                      </span>
                    </Link>
                  </td>
                ))}
              </tr>
            ) : (
              <tr key={`hueco-${fila.dia}`} data-hueco={fila.dia} className="text-secundario">
                <th
                  scope="row"
                  className="sticky left-0 z-10 border-b border-dashed border-borde bg-superficie px-3 py-1.5 text-left text-xs font-normal italic"
                >
                  {etiquetaTramo(fila.dia, fila.hasta)}
                </th>
                {redes.map((red) => (
                  <td key={red} className="border-b border-dashed border-borde px-3 py-1.5 text-xs">
                    {fila.redes.includes(red) ? (
                      <span className="inline-flex items-center gap-1 italic">
                        <CalendarX size={14} aria-hidden={true} />
                        Sin publicación
                        <span className="sr-only">
                          {" "}
                          {etiquetaTramo(fila.dia, fila.hasta)} en {NOMBRES_RED[red]}
                        </span>
                      </span>
                    ) : null}
                  </td>
                ))}
              </tr>
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}

function TarjetasMatriz({ filas, redes, seleccion }: Props) {
  return (
    <ul className="flex flex-col gap-2">
      {filas.map((fila) =>
        fila.tipo === "episodio" ? (
          <li
            key={fila.episodio.id}
            data-episodio={fila.episodio.id}
            className="rounded-md border border-borde bg-superficie p-2"
          >
            <div className="mb-1 flex items-center gap-1">
              {seleccion ? (
                <CasillaEpisodio episodio={fila.episodio} seleccion={seleccion} />
              ) : null}
              <Link
                to={`/estudio/${encodeURIComponent(fila.episodio.id)}`}
                className="flex min-h-11 min-w-0 flex-1 flex-col justify-center"
              >
                <span className="font-medium break-all">{fila.episodio.id}</span>
                <span className="text-xs text-secundario">
                  {formatearFechaHora(fila.episodio.fechaHora)}
                </span>
              </Link>
            </div>
            <div className="grid grid-cols-2 gap-1">
              {redes.map((red) => (
                <Link
                  key={red}
                  to={destino(fila.episodio, red)}
                  aria-label={nombreDeCelda(fila.episodio, red)}
                  className="flex min-h-11 flex-col justify-center gap-0.5 rounded-sm border border-borde px-2 py-1"
                >
                  <span className="flex items-center gap-1 text-xs text-secundario">
                    <IconoRed red={red} tamano={12} />
                    {NOMBRES_RED[red]}
                    <span className="ml-auto tabular-nums">
                      {horaCdmx(fila.episodio.redes[red].fechaEfectiva)}
                    </span>
                  </span>
                  <Insignia estado={fila.episodio.redes[red].estadoVisible} />
                </Link>
              ))}
            </div>
          </li>
        ) : (
          <li
            key={`hueco-${fila.dia}`}
            data-hueco={fila.dia}
            className="flex items-start gap-2 rounded-md border border-dashed border-borde px-3 py-2 text-xs text-secundario italic"
          >
            <CalendarX size={14} aria-hidden={true} className="mt-0.5 shrink-0" />
            <span>
              Sin publicación {fila.dia === fila.hasta ? "el" : "del"}{" "}
              {etiquetaTramo(fila.dia, fila.hasta)} en{" "}
              {fila.redes.map((red) => NOMBRES_RED[red]).join(", ")}.
            </span>
          </li>
        ),
      )}
    </ul>
  );
}

/** Tabla real en escritorio y tablet; tarjetas por episodio en móvil (sin desplazamiento horizontal). */
export function Matriz(props: Props) {
  const movil = useEsMovil();
  if (props.filas.length === 0) {
    return (
      <Vacio
        titulo="Sin episodios"
        descripcion="Ningún episodio coincide con los filtros."
        accion={
          props.onLimpiar ? <Boton onClick={props.onLimpiar}>Quitar filtros</Boton> : undefined
        }
      />
    );
  }
  return movil ? <TarjetasMatriz {...props} /> : <TablaMatriz {...props} />;
}
