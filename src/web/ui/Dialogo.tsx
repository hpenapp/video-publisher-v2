import { AlertDialog } from "radix-ui";
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Boton, type VarianteBoton } from "./Boton.tsx";

interface Props {
  abierto: boolean;
  onCambiar: (abierto: boolean) => void;
  titulo: string;
  descripcion?: ReactNode;
  children?: ReactNode;
  cancelar?: string;
  /** Botones extra entre «Cancelar» y la confirmación. */
  acciones?: ReactNode;
  /** Sin `confirmar` el diálogo solo tiene el botón de cierre. */
  confirmar?: {
    etiqueta: string;
    onClick: () => void;
    variante?: VarianteBoton;
    deshabilitado?: boolean;
    cargando?: boolean;
  };
  /** Fijo sobre los botones: no se pierde al desplazar el contenido. */
  pie?: ReactNode;
  /** Más ancho para contenido extenso. */
  ancho?: "normal" | "amplio";
}

/**
 * Zona con desplazamiento: si el contenido no cabe, se vuelve alcanzable con el teclado (axe
 * exige que toda región desplazable lo sea). Si cabe, no añade ninguna parada de tabulación.
 */
const atributosDeRegion = {
  tabIndex: 0,
  role: "group",
  "aria-label": "Contenido del diálogo",
} as const;

function CuerpoDesplazable({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [desborda, fijarDesborda] = useState(false);
  const medir = useCallback(() => {
    const zona = ref.current;
    if (zona) fijarDesborda(zona.scrollHeight > zona.clientHeight);
  }, []);
  useEffect(() => {
    const zona = ref.current;
    if (!zona) return;
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(zona);
    for (const hijo of Array.from(zona.children)) observador.observe(hijo);
    return () => observador.disconnect();
  }, [medir]);
  return (
    <div
      ref={ref}
      {...(desborda ? atributosDeRegion : {})}
      className="flex flex-col gap-3 overflow-y-auto overscroll-contain break-words px-4 py-3 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[var(--acento)]"
    >
      {children}
    </div>
  );
}

/**
 * Diálogo de confirmación sobre `AlertDialog` de Radix: el foco inicial queda en «Cancelar».
 * El botón de confirmar no cierra por sí solo; el que llama decide cuándo.
 */
export function Dialogo({
  abierto,
  onCambiar,
  titulo,
  descripcion,
  children,
  cancelar = "Cancelar",
  acciones,
  confirmar,
  ancho = "normal",
  pie,
}: Props) {
  // Los diálogos se abren por estado, sin `Trigger`: Radix no sabe a dónde devolver el foco al
  // cerrar. Se recuerda el elemento que lo tenía justo antes de abrir y se le devuelve.
  const quienAbrio = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (abierto && document.activeElement instanceof HTMLElement) {
      quienAbrio.current = document.activeElement;
    }
  }, [abierto]);

  return (
    <AlertDialog.Root open={abierto} onOpenChange={onCambiar}>
      <AlertDialog.Portal>
        <AlertDialog.Overlay className="aparecer fixed inset-0 z-40 bg-black/50" />
        <AlertDialog.Content
          onCloseAutoFocus={(evento) => {
            // Si al confirmar se cambió de sección, el foco ya está en el contenido: devolverlo
            // al enlace del menú lo sacaría de la pantalla nueva.
            if (document.activeElement?.id === "contenido") {
              evento.preventDefault();
              return;
            }
            // Si lo abrió un ítem de menú, ya no existe: el foco vuelve al disparador del menú.
            const origen = quienAbrio.current;
            // El ítem (o el contenedor) del menú puede seguir en el DOM sin poder recibir foco.
            const destino =
              origen?.isConnected && !origen.closest('[role="menu"]')
                ? origen
                : document.querySelector<HTMLElement>(
                    '[aria-haspopup="menu"]:not([data-menu-tema])',
                  );
            if (destino) {
              evento.preventDefault();
              destino.focus();
            }
          }}
          className={`entrar-dialogo fixed top-1/2 left-1/2 z-50 flex max-h-[90dvh] w-[calc(100vw-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col rounded-md border border-borde bg-elevada text-texto shadow-lg ${
            ancho === "amplio" ? "max-w-2xl" : "max-w-md"
          }`}
        >
          <div className="flex flex-col gap-1 break-words border-b border-borde px-4 py-3">
            <AlertDialog.Title className="text-base font-semibold">{titulo}</AlertDialog.Title>
            <AlertDialog.Description asChild>
              <div className="text-sm text-secundario">{descripcion ?? "Confirma la acción."}</div>
            </AlertDialog.Description>
          </div>
          {children ? <CuerpoDesplazable>{children}</CuerpoDesplazable> : null}
          {pie ? <div className="border-t border-borde px-4 pt-2">{pie}</div> : null}
          {/* Sin cuerpo ni pie, la cabecera ya separa: un segundo borde dejaría línea doble. */}
          <div
            className={`flex flex-wrap justify-end gap-2 px-4 py-3 ${
              children || pie ? "border-t border-borde" : ""
            }`}
          >
            <AlertDialog.Cancel asChild>
              <Boton variante="secundario">{cancelar}</Boton>
            </AlertDialog.Cancel>
            {acciones}
            {confirmar ? (
              <Boton
                variante={confirmar.variante ?? "primario"}
                onClick={confirmar.onClick}
                disabled={confirmar.deshabilitado}
                cargando={confirmar.cargando}
              >
                {confirmar.etiqueta}
              </Boton>
            ) : null}
          </div>
        </AlertDialog.Content>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
