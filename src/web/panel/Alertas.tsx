import { ArrowRight, CircleCheck, CircleX, Info, TriangleAlert, X } from "lucide-react";
import { Link } from "react-router";
import { NOMBRES_RED } from "../../compartido/redes.ts";
import type { Alerta, Resumen } from "../api/tipos.ts";
import { Boton } from "../ui/Boton.tsx";

const GRAVEDAD = {
  critica: { titulo: "Críticas", etiqueta: "Crítica", icono: CircleX, color: "--problema" },
  atencion: { titulo: "Atención", etiqueta: "Atención", icono: TriangleAlert, color: "--atencion" },
  info: { titulo: "Informativas", etiqueta: "Info", icono: Info, color: "--aprobado" },
} as const;

/** Enlace al episodio (y a su red), a Conexiones o a la bandeja de comentarios; `null` si no aplica. */
export function destinoDeAlerta(
  alerta: Pick<Alerta, "episodioId" | "red"> & { codigo?: Alerta["codigo"] },
): string | null {
  if (alerta.codigo === "credencial") return "/conexiones";
  if (alerta.codigo === "comentarios_pendientes") return "/comentarios";
  if (!alerta.episodioId) return null;
  const ruta = `/estudio/${encodeURIComponent(alerta.episodioId)}`;
  return alerta.red ? `${ruta}?red=${alerta.red}` : ruta;
}

/** «ep03-animal-3 en YouTube»: a qué se refiere la alerta. */
const nombreDe = (alerta: Alerta): string =>
  alerta.episodioId
    ? `${alerta.episodioId}${alerta.red ? ` en ${NOMBRES_RED[alerta.red]}` : ""}`
    : alerta.red
      ? NOMBRES_RED[alerta.red]
      : "episodio";

interface Props {
  alertas: Resumen["alertas"];
  onDescartar: (clave: string) => void;
  /** Clave que se está descartando (deshabilita su botón). */
  descartando?: string | null;
}

export function Alertas({ alertas, onDescartar, descartando = null }: Props) {
  if (alertas.length === 0) {
    return (
      <p className="flex items-center gap-2 rounded-sm border border-borde bg-superficie px-3 py-2 text-sm text-secundario">
        <CircleCheck size={16} aria-hidden={true} className="text-publicado" />
        Sin alertas: nada requiere tu atención ahora mismo.
      </p>
    );
  }
  const grupos = (["critica", "atencion", "info"] as const)
    .map((gravedad) => ({ gravedad, items: alertas.filter((a) => a.gravedad === gravedad) }))
    .filter((grupo) => grupo.items.length > 0);

  return (
    <div className="flex flex-col gap-3">
      {grupos.map(({ gravedad, items }) => {
        const { titulo, etiqueta, icono: Icono, color } = GRAVEDAD[gravedad];
        return (
          <section key={gravedad} aria-label={`Alertas: ${titulo.toLowerCase()}`}>
            <h3 className="mb-1 text-xs font-semibold text-secundario uppercase">
              {titulo} ({items.length})
            </h3>
            <ul className="flex flex-col gap-1.5">
              {items.map((alerta) => {
                const destino = destinoDeAlerta(alerta);
                return (
                  <li
                    key={alerta.clave}
                    className="flex flex-wrap items-start gap-2 rounded-sm border bg-superficie p-2"
                    style={{ borderColor: `color-mix(in oklab, var(${color}) 50%, var(--borde))` }}
                  >
                    <span className="mt-0.5 shrink-0" style={{ color: `var(${color})` }}>
                      <Icono size={16} aria-hidden={true} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">
                        <span className="sr-only">{etiqueta}: </span>
                        {alerta.titulo}
                      </p>
                      <p className="text-xs break-words text-secundario">{alerta.detalle}</p>
                    </div>
                    <div className="flex shrink-0 gap-1">
                      {destino ? (
                        <Link
                          to={destino}
                          aria-label={`Abrir ${nombreDe(alerta)}`}
                          className="inline-flex min-h-11 items-center gap-1 rounded-sm border border-borde px-3 text-sm font-medium hover:bg-elevada md:min-h-8"
                        >
                          Abrir
                          <ArrowRight size={14} aria-hidden={true} />
                        </Link>
                      ) : null}
                      {gravedad !== "critica" ? (
                        <Boton
                          variante="fantasma"
                          aria-label={`Descartar: ${alerta.titulo} (${nombreDe(alerta)})`}
                          disabled={descartando === alerta.clave}
                          onClick={() => onDescartar(alerta.clave)}
                          icono={<X size={14} aria-hidden={true} />}
                        >
                          Descartar
                        </Boton>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
