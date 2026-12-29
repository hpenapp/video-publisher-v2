import { Clock } from "lucide-react";
import { etiquetaFranja } from "../../compartido/metricas.ts";
import { NOMBRES_RED } from "../../compartido/redes.ts";
import { mensajeDeError } from "../api/cliente.ts";
import { useMejoresHoras } from "../api/consultas.ts";
import type { Franja } from "../api/tipos.ts";
import { AvisoEnLinea } from "../ui/Avisos.tsx";
import { Esqueleto } from "../ui/Esqueleto.tsx";
import { IconoRed } from "../ui/IconoRed.tsx";
import { numero } from "./tendencia.ts";

function Lista({ franjas }: { franjas: readonly Franja[] }) {
  return (
    <ol className="flex flex-col gap-0.5 text-sm">
      {franjas.map((f, i) => (
        <li key={`${f.dia}-${f.hora}`} className="flex flex-wrap items-baseline gap-x-2">
          <span className={i === 0 ? "font-semibold" : undefined}>{etiquetaFranja(f)}</span>
          <span className="text-xs text-secundario tabular-nums">
            {numero(Math.round(f.promedio))} interacciones por publicación · {f.publicaciones}{" "}
            {f.publicaciones === 1 ? "publicación" : "publicaciones"}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Mejores franjas por red, en hora de Ciudad de México. Sin datos suficientes no recomienda nada. */
export function MejoresHoras() {
  const consulta = useMejoresHoras();
  return (
    <section aria-labelledby="titulo-mejores-horas" className="flex flex-col gap-2">
      <h2 id="titulo-mejores-horas" className="flex items-center gap-2 text-sm font-semibold">
        <Clock size={16} aria-hidden={true} />
        Mejores horas
      </h2>
      <p className="text-xs text-secundario">
        Horas de Ciudad de México, según las interacciones de tus publicaciones medidas. Es solo una
        guía: nunca cambia una fecha por sí sola.
      </p>
      {consulta.isPending ? (
        <Esqueleto className="h-24 w-full" etiqueta="Cargando mejores horas" />
      ) : null}
      {consulta.isError ? (
        <AvisoEnLinea tipo="error">{mensajeDeError(consulta.error)}</AvisoEnLinea>
      ) : null}
      {consulta.data ? (
        <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
          {consulta.data.redes.map((red) => (
            <li
              key={red.red}
              className="flex flex-col gap-2 rounded-md border border-borde bg-superficie p-3"
            >
              <h3 className="flex items-center gap-2 text-sm font-semibold">
                <IconoRed red={red.red} />
                {NOMBRES_RED[red.red]}
              </h3>
              {red.estado === "insuficiente" ? (
                <p className="text-sm text-secundario">
                  Datos insuficientes: {red.medidas} de {red.minimo} publicaciones medidas. Todavía
                  no se recomienda ninguna hora.
                </p>
              ) : (
                <>
                  <Lista franjas={red.propias} />
                  {red.zernio ? (
                    <div className="flex flex-col gap-1 border-t border-borde pt-2">
                      <span className="text-xs font-medium text-secundario">
                        Según Zernio{red.coinciden ? " (coincide con tus datos)" : ""}
                      </span>
                      <Lista franjas={red.zernio} />
                    </div>
                  ) : null}
                </>
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
