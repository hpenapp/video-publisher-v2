import {
  CalendarClock,
  CalendarX,
  CheckCheck,
  CircleCheck,
  CircleX,
  Clock,
  Eye,
  Inbox,
  PencilLine,
  Upload,
} from "lucide-react";
import type { ComponentType } from "react";
import type { EstadoVisible } from "../../compartido/estados.ts";

interface Definicion {
  etiqueta: string;
  icono: ComponentType<{ size?: number; "aria-hidden"?: boolean; className?: string }>;
  /** Token de color (variable CSS). */
  color: string;
}

export const ESTADOS: Record<EstadoVisible, Definicion> = {
  borrador: { etiqueta: "Borrador", icono: PencilLine, color: "--borrador" },
  aprobado: { etiqueta: "Aprobado", icono: CircleCheck, color: "--aprobado" },
  programado: { etiqueta: "Programado", icono: CalendarClock, color: "--programado" },
  publicado: { etiqueta: "Publicado", icono: CheckCheck, color: "--publicado" },
  error: { etiqueta: "Con error", icono: CircleX, color: "--problema" },
  subiendo: { etiqueta: "Subiendo", icono: Upload, color: "--aprobado" },
  revisar: { etiqueta: "Revisar", icono: Eye, color: "--problema" },
  por_confirmar: { etiqueta: "Por confirmar", icono: Clock, color: "--atencion" },
  en_buzon: { etiqueta: "En el buzón", icono: Inbox, color: "--atencion" },
  fallo: { etiqueta: "Falló", icono: CircleX, color: "--problema" },
  vencido: { etiqueta: "Vencido", icono: CalendarX, color: "--atencion" },
};

interface Props {
  estado: EstadoVisible;
  /** Solo el icono, con el texto accesible. */
  compacta?: boolean;
  className?: string;
}

/** Todo estado lleva icono y texto: nunca solo color. */
export function Insignia({ estado, compacta = false, className = "" }: Props) {
  const { etiqueta, icono: Icono, color } = ESTADOS[estado];
  return (
    <span
      data-estado={estado}
      title={compacta ? etiqueta : undefined}
      className={`inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-medium ${className}`}
      style={{
        color: `var(${color})`,
        background: `color-mix(in oklab, var(${color}) 12%, transparent)`,
      }}
    >
      <Icono size={compacta ? 14 : 12} aria-hidden={true} />
      <span className={compacta ? "sr-only" : undefined}>{etiqueta}</span>
    </span>
  );
}
