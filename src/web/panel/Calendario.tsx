import { CalendarX, ChevronLeft, ChevronRight } from "lucide-react";
import { Link } from "react-router";
import { NOMBRES_RED, REDES, type Red } from "../../compartido/redes.ts";
import type { EpisodioVista, Hueco } from "../api/tipos.ts";
import { Boton } from "../ui/Boton.tsx";
import { ESTADOS, Insignia } from "../ui/Insignia.tsx";
import { Leyenda } from "../ui/Leyenda.tsx";
import { useEsMovil } from "../ui/useMovil.ts";
import { Vacio } from "../ui/Vacio.tsx";
import {
  type ChipDia,
  chipsPorDia,
  DIAS_SEMANA,
  etiquetaDia,
  horaCdmx,
  type Mes,
  mesDe,
  nombreMes,
  semanasDelMes,
} from "./calendario.ts";

interface Props {
  episodios: readonly EpisodioVista[];
  mes: Mes;
  /** Hoy en CDMX, `AAAA-MM-DD`. */
  hoy: string;
  huecos: readonly Hueco[];
  /** Con filtro de red, solo esa red cuenta para los huecos y para el enlace. */
  red: Red | null;
  onMes: (accion: "anterior" | "siguiente" | "hoy") => void;
}

const corto = (id: string) => id.split("-")[0] ?? id;

function Punto({ episodio, red }: { episodio: EpisodioVista; red: Red }) {
  const visible = episodio.redes[red].estadoVisible;
  const { icono: Icono, color, etiqueta } = ESTADOS[visible];
  return (
    <span style={{ color: `var(${color})` }} title={`${NOMBRES_RED[red]}: ${etiqueta}`}>
      <Icono size={14} aria-hidden={true} />
    </span>
  );
}

/** Nombre accesible del chip: episodio, hora y el estado de cada red. */
function nombreDeChip(chip: ChipDia, episodio: EpisodioVista): string {
  const redes = chip.redes
    .map((r) => `${NOMBRES_RED[r]}: ${ESTADOS[episodio.redes[r].estadoVisible].etiqueta}`)
    .join("; ");
  return `${episodio.id}, ${horaCdmx(chip.fechaHora)}. ${redes}`;
}

const destinoChip = (chip: ChipDia, red: Red | null) =>
  `/estudio/${encodeURIComponent(chip.episodioId)}?red=${red && chip.redes.includes(red) ? red : (chip.redes[0] ?? "youtube")}`;

function Chip({
  chip,
  episodio,
  red,
}: {
  chip: ChipDia;
  episodio: EpisodioVista;
  red: Red | null;
}) {
  return (
    <Link
      to={destinoChip(chip, red)}
      aria-label={nombreDeChip(chip, episodio)}
      className="flex flex-col gap-0.5 rounded-sm border border-borde bg-superficie px-1.5 py-1 text-xs hover:bg-elevada"
    >
      <span className="flex items-baseline justify-between gap-1">
        <span className="font-medium">{corto(chip.episodioId)}</span>
        <span className="text-secundario tabular-nums">{horaCdmx(chip.fechaHora)}</span>
      </span>
      <span className="flex gap-1" aria-hidden={true}>
        {REDES.filter((r) => chip.redes.includes(r)).map((r) => (
          <Punto key={r} episodio={episodio} red={r} />
        ))}
      </span>
    </Link>
  );
}

function AgendaDia({
  dia,
  chips,
  episodios,
  tieneHueco,
  red,
}: {
  dia: string;
  chips: readonly ChipDia[];
  episodios: ReadonlyMap<string, EpisodioVista>;
  tieneHueco: boolean;
  red: Red | null;
}) {
  return (
    <section
      aria-label={etiquetaDia(dia)}
      className="rounded-md border border-borde bg-superficie p-2"
    >
      <h3 className="mb-1 flex items-center gap-2 text-sm font-semibold">
        {etiquetaDia(dia)}
        {tieneHueco ? (
          <span className="inline-flex items-center gap-1 text-xs font-normal text-atencion">
            <CalendarX size={14} aria-hidden={true} />
            Hay redes sin publicación
          </span>
        ) : null}
      </h3>
      <ul className="flex flex-col gap-1">
        {chips.map((chip) => {
          const episodio = episodios.get(chip.episodioId);
          if (!episodio) return null;
          return (
            <li key={`${chip.episodioId}-${chip.dia}`}>
              <Link
                to={destinoChip(chip, red)}
                aria-label={nombreDeChip(chip, episodio)}
                className="flex min-h-11 flex-col justify-center gap-1 rounded-sm border border-borde px-2 py-1 text-sm"
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="font-medium break-all">{episodio.id}</span>
                  <span className="text-xs text-secundario tabular-nums">
                    {horaCdmx(chip.fechaHora)}
                  </span>
                </span>
                <span className="flex flex-wrap gap-1">
                  {REDES.filter((r) => chip.redes.includes(r)).map((r) => (
                    <span key={r} className="inline-flex items-center gap-1 text-xs">
                      <span className="text-secundario">{NOMBRES_RED[r]}</span>
                      <Insignia estado={episodio.redes[r].estadoVisible} compacta />
                    </span>
                  ))}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Un tramo de la agenda: un día con episodios, o días seguidos que solo tienen hueco. */
function tramos(
  dias: readonly string[],
  conChips: (dia: string) => boolean,
  conHueco: Set<string>,
) {
  const salida: string[][] = [];
  let abierto: string[] | null = null;
  for (const dia of dias) {
    if (conChips(dia)) {
      salida.push([dia]);
      abierto = null;
    } else if (!conHueco.has(dia)) {
      abierto = null;
    } else if (abierto) {
      abierto.push(dia);
    } else {
      abierto = [dia];
      salida.push(abierto);
    }
  }
  return salida;
}

/** Mes con la semana desde el lunes, en CDMX. En móvil: agenda por día. */
export function Calendario({ episodios, mes, hoy, huecos, red, onMes }: Props) {
  const movil = useEsMovil();
  // Con filtro de red, el calendario (y su leyenda) solo pinta esa red, como la matriz.
  const chips = chipsPorDia(episodios, red ? [red] : REDES);
  const porId = new Map(episodios.map((e) => [e.id, e]));
  const diasConHueco = new Set(
    huecos.filter((h) => red === null || h.red === red).map((h) => h.dia),
  );
  const semanas = semanasDelMes(mes);
  const diasDelMes = semanas.flat().filter((dia) => mesDe(dia) === mes);
  const agenda = tramos(diasDelMes, (dia) => chips.has(dia), diasConHueco);
  // La rejilla pinta además los días vecinos; la agenda móvil, solo los del mes.
  const diasVisibles = movil ? diasDelMes : semanas.flat();
  const estadosVisibles = diasVisibles.flatMap((dia) =>
    (chips.get(dia) ?? []).flatMap((chip) => {
      const episodio = porId.get(chip.episodioId);
      return episodio ? chip.redes.map((r) => episodio.redes[r].estadoVisible) : [];
    }),
  );

  return (
    <section aria-label="Calendario mensual" className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-base font-semibold first-letter:uppercase">{nombreMes(mes)}</h2>
        <Boton
          className="min-w-11"
          aria-label="Mes anterior"
          onClick={() => onMes("anterior")}
          icono={<ChevronLeft size={16} aria-hidden={true} />}
        />
        <Boton onClick={() => onMes("hoy")}>Hoy</Boton>
        <Boton
          className="min-w-11"
          aria-label="Mes siguiente"
          onClick={() => onMes("siguiente")}
          icono={<ChevronRight size={16} aria-hidden={true} />}
        />
      </div>
      <Leyenda
        estados={estadosVisibles}
        sinPublicacion={diasVisibles.some((dia) => diasConHueco.has(dia))}
      />
      {movil ? (
        agenda.length === 0 ? (
          <Vacio titulo="Sin episodios este mes" descripcion="Usa ‹ › para ver otros meses." />
        ) : (
          <div className="flex flex-col gap-2">
            {agenda.map((tramo) => {
              const [dia = "", ...resto] = tramo;
              const ultimo = resto.at(-1);
              return ultimo ? (
                <p
                  key={dia}
                  className="flex flex-wrap items-center gap-x-2 rounded-md border border-borde bg-superficie p-2 text-sm font-semibold"
                >
                  Del {etiquetaDia(dia)} al {etiquetaDia(ultimo)}
                  <span className="inline-flex items-center gap-1 text-xs font-normal text-atencion">
                    <CalendarX size={14} aria-hidden={true} />
                    Hay redes sin publicación
                  </span>
                </p>
              ) : (
                <AgendaDia
                  key={dia}
                  dia={dia}
                  chips={chips.get(dia) ?? []}
                  episodios={porId}
                  tieneHueco={diasConHueco.has(dia)}
                  red={red}
                />
              );
            })}
          </div>
        )
      ) : (
        <div className="overflow-hidden rounded-md border border-borde">
          <table className="w-full table-fixed border-separate border-spacing-0 text-sm">
            <caption className="sr-only">Episodios de {nombreMes(mes)}</caption>
            <thead>
              <tr>
                {DIAS_SEMANA.map((nombre) => (
                  <th
                    key={nombre}
                    scope="col"
                    className="border-b border-borde bg-superficie px-2 py-1.5 text-left text-xs font-semibold text-secundario capitalize"
                  >
                    {nombre}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {semanas.map((semana) => (
                <tr key={semana[0]}>
                  {semana.map((dia) => {
                    const delMes = mesDe(dia) === mes;
                    const lista = chips.get(dia) ?? [];
                    return (
                      <td
                        key={dia}
                        data-dia={dia}
                        className={`h-24 border-r border-b border-borde p-1 align-top ${delMes ? "bg-superficie" : "bg-fondo text-secundario"}`}
                      >
                        <div className="mb-1 flex items-center justify-between gap-1 text-xs">
                          <span
                            className={`inline-flex min-w-5 justify-center rounded-sm px-1 tabular-nums ${dia === hoy ? "bg-acento font-semibold text-sobre-acento" : ""}`}
                          >
                            {Number(dia.slice(8))}
                            {dia === hoy ? <span className="sr-only"> (hoy)</span> : null}
                          </span>
                          {diasConHueco.has(dia) ? (
                            <span
                              className="inline-flex items-center gap-0.5 text-atencion"
                              title="Hay redes sin publicación"
                            >
                              <CalendarX size={14} aria-hidden={true} />
                              <span className="sr-only">
                                Hay redes sin publicación el {etiquetaDia(dia)}
                              </span>
                            </span>
                          ) : null}
                        </div>
                        <div className="flex flex-col gap-1">
                          {lista.map((chip) => {
                            const episodio = porId.get(chip.episodioId);
                            return episodio ? (
                              <Chip
                                key={`${chip.episodioId}-${chip.dia}`}
                                chip={chip}
                                episodio={episodio}
                                red={red}
                              />
                            ) : null;
                          })}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
