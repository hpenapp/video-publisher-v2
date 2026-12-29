import {
  CalendarCheck,
  CircleCheck,
  Copy,
  EllipsisVertical,
  FlaskConical,
  Save,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  Undo2,
  Upload,
} from "lucide-react";
import { DropdownMenu } from "radix-ui";
import type { ReactNode } from "react";
import { Boton } from "../ui/Boton.tsx";
import type { Paso, TipoPaso } from "./siguientePaso.ts";

const ICONOS: Record<TipoPaso, ReactNode> = {
  guardar: <Save size={16} aria-hidden={true} />,
  corregir: <TriangleAlert size={16} aria-hidden={true} />,
  aprobar: <ShieldCheck size={16} aria-hidden={true} />,
  programar: <Upload size={16} aria-hidden={true} />,
  copiar: <Copy size={16} aria-hidden={true} />,
  subiendo: <Upload size={16} aria-hidden={true} />,
  listo: <CircleCheck size={16} aria-hidden={true} />,
};

export interface AccionMenu {
  id: string;
  etiqueta: string;
  icono: "simular" | "subir" | "copiar" | "marcar" | "restablecer" | "descartar" | "eliminar";
  onElegir: () => void;
  peligro?: boolean;
  /** Si hay motivo, se muestra deshabilitada y lo dice. */
  motivo?: string | null;
}

const ICONOS_MENU = {
  simular: FlaskConical,
  subir: Upload,
  copiar: Copy,
  marcar: CalendarCheck,
  restablecer: Undo2,
  descartar: Undo2,
  eliminar: Trash2,
} as const;

interface Props {
  paso: Paso;
  estado: string;
  guardando: boolean;
  onPrincipal: () => void;
  acciones: readonly AccionMenu[];
}

/** Barra fija: estado, menú de acciones secundarias y un único botón principal. */
export function BarraAcciones({ paso, estado, guardando, onPrincipal, acciones }: Props) {
  return (
    <section
      aria-label="Acciones"
      className="sticky bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-20 flex items-center justify-between gap-2 border-t border-borde bg-superficie px-4 py-2 md:bottom-0"
    >
      <p className="min-w-0 flex-1 truncate text-xs text-secundario" aria-live="polite">
        {estado}
      </p>
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <Boton variante="secundario" aria-label="Más acciones" className="min-w-11 px-2">
            <EllipsisVertical size={16} aria-hidden={true} />
            <span className="hidden sm:inline">Otras</span>
          </Boton>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            side="top"
            sideOffset={6}
            className="entrar-flotante z-50 min-w-52 rounded-md border border-borde bg-elevada p-1 text-sm text-texto shadow-lg"
          >
            {acciones.length === 0 ? (
              <p className="px-2 py-1.5 text-secundario">No hay otras acciones.</p>
            ) : null}
            {acciones.map((accion) => {
              const Icono = ICONOS_MENU[accion.icono];
              return (
                <DropdownMenu.Item
                  key={accion.id}
                  // Sin `disabled`: Radix lo saltaría y el motivo no se podría oír.
                  onSelect={(evento) =>
                    accion.motivo ? evento.preventDefault() : accion.onElegir()
                  }
                  aria-disabled={accion.motivo ? true : undefined}
                  data-inactivo={accion.motivo ? true : undefined}
                  className={`flex min-h-11 cursor-pointer items-center gap-2 rounded-sm px-2 py-1.5 outline-none data-[inactivo]:cursor-default data-[inactivo]:text-secundario data-[highlighted]:bg-fondo md:min-h-8 ${
                    accion.peligro ? "text-problema" : ""
                  }`}
                >
                  <Icono size={14} aria-hidden={true} />
                  {accion.etiqueta}
                  {accion.motivo ? <span className="ml-auto text-xs">{accion.motivo}</span> : null}
                </DropdownMenu.Item>
              );
            })}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      {paso.accionable ? (
        <Boton
          variante="primario"
          cargando={guardando}
          onClick={onPrincipal}
          title={paso.tipo === "guardar" ? "Guardar (Ctrl+S)" : undefined}
          aria-keyshortcuts={paso.tipo === "guardar" ? "Control+S" : undefined}
          icono={ICONOS[paso.tipo]}
        >
          {paso.etiqueta}
        </Boton>
      ) : (
        <span
          className={`inline-flex min-h-11 items-center gap-1.5 px-2 text-sm font-medium md:min-h-8 ${
            paso.tipo === "subiendo" ? "text-aprobado" : "text-publicado"
          }`}
        >
          {ICONOS[paso.tipo]}
          {paso.etiqueta}
        </span>
      )}
    </section>
  );
}
