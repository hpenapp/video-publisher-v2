import { CalendarDays, Rows3, Search, X } from "lucide-react";
import { NOMBRES_RED, REDES } from "../../compartido/redes.ts";
import { Boton } from "../ui/Boton.tsx";
import { Entrada } from "../ui/Campo.tsx";
import { ESTADOS } from "../ui/Insignia.tsx";
import { ESTADOS_FILTRABLES, type Filtros, hayFiltros, type Vista } from "./filtros.ts";

interface Props {
  filtros: Filtros;
  onCambiar: (cambios: Partial<Filtros>) => void;
  onLimpiar: () => void;
}

const SELECTOR =
  "w-full min-h-11 rounded-sm border border-control bg-superficie px-2 text-base text-texto md:min-h-8 md:text-sm";

const VISTAS: { valor: Vista; etiqueta: string; icono: typeof Rows3 }[] = [
  { valor: "matriz", etiqueta: "Matriz", icono: Rows3 },
  { valor: "calendario", etiqueta: "Calendario", icono: CalendarDays },
];

/** Vista, red, estado y texto. Todo vive en la URL (lo maneja `PaginaPanel`). */
export function BarraFiltros({ filtros, onCambiar, onLimpiar }: Props) {
  return (
    <search aria-label="Filtros del panel" className="flex flex-wrap items-end gap-2">
      <fieldset className="m-0 flex gap-1 border-0 p-0">
        <legend className="sr-only">Vista</legend>
        {VISTAS.map(({ valor, etiqueta, icono: Icono }) => (
          <Boton
            key={valor}
            variante={filtros.vista === valor ? "primario" : "secundario"}
            aria-pressed={filtros.vista === valor}
            onClick={() => onCambiar({ vista: valor })}
            icono={<Icono size={14} aria-hidden={true} />}
          >
            {etiqueta}
          </Boton>
        ))}
      </fieldset>
      <div className="flex min-w-32 flex-1 flex-col gap-1 text-xs font-medium text-secundario">
        <label htmlFor="panel-red">Red</label>
        <select
          id="panel-red"
          className={SELECTOR}
          value={filtros.red ?? ""}
          onChange={(e) => {
            const valor = REDES.find((r) => r === e.target.value) ?? null;
            onCambiar({ red: valor });
          }}
        >
          <option value="">Todas</option>
          {REDES.map((red) => (
            <option key={red} value={red}>
              {NOMBRES_RED[red]}
            </option>
          ))}
        </select>
      </div>
      <div className="flex min-w-32 flex-1 flex-col gap-1 text-xs font-medium text-secundario">
        <label htmlFor="panel-estado">Estado</label>
        <select
          id="panel-estado"
          className={SELECTOR}
          value={filtros.estado ?? ""}
          onChange={(e) => {
            const valor = ESTADOS_FILTRABLES.find((s) => s === e.target.value) ?? null;
            onCambiar({ estado: valor });
          }}
        >
          <option value="">Todos</option>
          {ESTADOS_FILTRABLES.map((estado) => (
            <option key={estado} value={estado}>
              {ESTADOS[estado].etiqueta}
            </option>
          ))}
        </select>
      </div>
      <div className="relative flex min-w-40 flex-[2] flex-col gap-1 text-xs font-medium text-secundario">
        <label htmlFor="panel-buscar">Buscar episodio</label>
        <Search
          size={14}
          aria-hidden={true}
          className="pointer-events-none absolute bottom-[0.9rem] left-2.5 text-secundario md:bottom-2.5"
        />
        <Entrada
          id="panel-buscar"
          type="search"
          placeholder="ep09, animal…"
          value={filtros.q}
          onChange={(e) => onCambiar({ q: e.target.value })}
          className="pl-8 md:py-1"
        />
      </div>
      {hayFiltros(filtros) ? (
        <Boton variante="fantasma" onClick={onLimpiar} icono={<X size={14} aria-hidden={true} />}>
          Limpiar filtros
        </Boton>
      ) : null}
    </search>
  );
}
