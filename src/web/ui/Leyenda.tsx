import { CalendarX } from "lucide-react";
import type { EstadoVisible } from "../../compartido/estados.ts";
import { ESTADOS } from "./Insignia.tsx";

/** Qué significa cada icono y color: solo los estados que hay en pantalla. */
export function Leyenda({
  estados,
  sinPublicacion = false,
}: {
  estados: Iterable<EstadoVisible>;
  sinPublicacion?: boolean;
}) {
  const presentes = new Set(estados);
  const orden = (Object.keys(ESTADOS) as EstadoVisible[]).filter((e) => presentes.has(e));
  return (
    <ul aria-label="Leyenda" className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-secundario">
      {orden.map((estado) => {
        const { icono: Icono, color, etiqueta } = ESTADOS[estado];
        return (
          <li key={estado} className="inline-flex items-center gap-1">
            <span style={{ color: `var(${color})` }}>
              <Icono size={14} aria-hidden={true} />
            </span>
            {etiqueta}
          </li>
        );
      })}
      {sinPublicacion ? (
        <li className="inline-flex items-center gap-1">
          <span className="text-atencion">
            <CalendarX size={14} aria-hidden={true} />
          </span>
          Hay redes sin publicación
        </li>
      ) : null}
    </ul>
  );
}
