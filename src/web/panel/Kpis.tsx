import { formatearFechaHora } from "../../compartido/fechas.ts";
import { NOMBRES_RED, REDES, type Red } from "../../compartido/redes.ts";
import type { KpiRed, Resumen } from "../api/tipos.ts";
import { IconoRed } from "../ui/IconoRed.tsx";

interface Props {
  resumen: Resumen;
  /** Red filtrada: su tarjeta queda pulsada. Los números siguen siendo globales. */
  red: Red | null;
  onElegir: (red: Red | null) => void;
}

const SEGMENTOS = [
  { campo: "publicados", color: "--publicado", etiqueta: "publicados" },
  { campo: "programados", color: "--programado", etiqueta: "programados" },
  { campo: "porConfirmar", color: "--atencion", etiqueta: "por confirmar" },
  { campo: "problemas", color: "--problema", etiqueta: "con problemas" },
  { campo: "aprobados", color: "--aprobado", etiqueta: "aprobados" },
  { campo: "borradores", color: "--borrador", etiqueta: "en borrador" },
] as const;

const DETALLE = [
  { campo: "programados", largo: "Programados", corto: "prog." },
  { campo: "aprobados", largo: "Aprobados", corto: "aprob." },
  { campo: "borradores", largo: "Borradores", corto: "borr." },
  { campo: "porConfirmar", largo: "Por confirmar", corto: "por conf." },
  { campo: "problemas", largo: "Problemas", corto: "con problemas" },
] as const;

/** El mismo color que su tramo en la barra: sirve de leyenda sin ocupar sitio. */
function Muestra({ campo }: { campo: (typeof SEGMENTOS)[number]["campo"] }) {
  const color = SEGMENTOS.find((s) => s.campo === campo)?.color;
  return (
    <span
      aria-hidden={true}
      className="mr-1 inline-block size-2 rounded-[2px]"
      style={{ background: `var(${color})` }}
    />
  );
}

function Barra({ kpi }: { kpi: KpiRed }) {
  const descripcion = SEGMENTOS.filter((s) => kpi[s.campo] > 0)
    .map((s) => `${kpi[s.campo]} ${s.etiqueta}`)
    .join(", ");
  return (
    <div
      role="img"
      aria-label={descripcion === "" ? "Sin episodios" : descripcion}
      className="flex h-2 w-full overflow-hidden rounded-sm bg-borde"
    >
      {SEGMENTOS.map((s) =>
        kpi[s.campo] > 0 && kpi.total > 0 ? (
          <span
            key={s.campo}
            style={{ width: `${(kpi[s.campo] / kpi.total) * 100}%`, background: `var(${s.color})` }}
          />
        ) : null,
      )}
    </div>
  );
}

/** Una tarjeta por red; al pulsarla filtra el Panel por esa red (y al pulsarla otra vez, lo quita). */
export function Kpis({ resumen, red, onElegir }: Props) {
  return (
    <ul className="grid grid-cols-2 gap-2 xl:grid-cols-4" aria-label="Estado por red">
      {REDES.map((nombre) => {
        const kpi = resumen.kpis[nombre];
        const activa = red === nombre;
        return (
          <li key={nombre}>
            <button
              type="button"
              aria-pressed={activa}
              aria-label={`${NOMBRES_RED[nombre]}: ${kpi.publicados} de ${kpi.total} publicados. ${activa ? "Quitar filtro" : "Filtrar por esta red"}`}
              onClick={() => onElegir(activa ? null : nombre)}
              className={`flex min-h-11 w-full flex-col gap-1 rounded-md border p-2 text-left md:gap-2 md:p-3 transition-colors duration-100 ${
                activa ? "border-acento bg-elevada" : "border-borde bg-superficie hover:bg-elevada"
              }`}
            >
              <span className="flex items-center gap-2 text-sm font-semibold">
                <IconoRed red={nombre} />
                {NOMBRES_RED[nombre]}
              </span>
              <span className="text-xl font-semibold tabular-nums">
                <Muestra campo="publicados" />
                {kpi.publicados}
                <span className="text-sm font-normal text-secundario">/{kpi.total} publicados</span>
              </span>
              <Barra kpi={kpi} />
              {/* Los ceros no se listan; en móvil, abreviados en el menor número de líneas. */}
              <span className="flex flex-wrap gap-x-2 text-xs text-secundario md:flex-col md:gap-y-0.5">
                {DETALLE.map(({ campo, largo, corto }) =>
                  kpi[campo] > 0 ? (
                    <span
                      key={campo}
                      className={campo === "problemas" ? "font-medium text-problema" : undefined}
                    >
                      <Muestra campo={campo} />
                      <span className="max-md:hidden">
                        {largo}: {kpi[campo]}
                      </span>
                      <span className="md:hidden">
                        {kpi[campo]} {corto}
                      </span>
                    </span>
                  ) : null,
                )}
                <span>
                  {kpi.proxima
                    ? `Próxima: ${formatearFechaHora(kpi.proxima)}`
                    : "Sin próxima salida"}
                </span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}
