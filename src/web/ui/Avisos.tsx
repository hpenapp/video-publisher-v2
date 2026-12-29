import { ArrowUp, CircleCheck, CircleX, Info, X } from "lucide-react";
import {
  createContext,
  type ReactNode,
  use,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ErrorApi, mensajeDeError } from "../api/cliente.ts";
import { useSinConexion } from "../api/consultas.ts";
import { Boton } from "./Boton.tsx";

export type TipoAviso = "exito" | "error" | "info";

interface Aviso {
  id: number;
  tipo: TipoAviso;
  texto: string;
}

interface ContextoAvisos {
  avisar(tipo: TipoAviso, texto: string): void;
}

const Contexto = createContext<ContextoAvisos>({ avisar: () => {} });

export function useAvisos(): ContextoAvisos {
  return use(Contexto);
}

const ICONOS = { exito: CircleCheck, error: CircleX, info: Info };
const COLORES = { exito: "--publicado", error: "--problema", info: "--aprobado" };

/**
 * Hasta cuatro errores y, aparte, hasta cuatro confirmaciones: los errores no les quitan sitio, así
 * que un «En cola» y su «se omitió» no se desplazan entre sí. El alto de la pila está limitado.
 */
function recortar(avisos: Aviso[]): Aviso[] {
  const errores = avisos.filter((a) => a.tipo === "error").slice(-4);
  const otros = avisos.filter((a) => a.tipo !== "error").slice(-4);
  return avisos.filter((a) => errores.includes(a) || otros.includes(a));
}

/** Avisos efímeros (salvo los errores) anunciados con `aria-live="polite"`. */
export function ProveedorAvisos({ children }: { children: ReactNode }) {
  const [avisos, fijar] = useState<Aviso[]>([]);

  const avisar = useCallback((tipo: TipoAviso, texto: string) => {
    const id = Date.now() + Math.random();
    fijar((actuales) => recortar([...actuales, { id, tipo, texto }]));
    // Un error se queda hasta que se cierra: si caduca solo, puede perderse sin leerlo.
    if (tipo !== "error") {
      setTimeout(() => fijar((actuales) => actuales.filter((a) => a.id !== id)), 6000);
    }
  }, []);
  const valor = useMemo(() => ({ avisar }), [avisar]);

  // Si la pila no cabe, se desplaza ella sola hasta el aviso más nuevo.
  const pila = useRef<HTMLDivElement>(null);
  const ultimo = avisos.at(-1)?.id;
  // Al bajar, los errores antiguos quedan fuera de vista: se dice y se puede volver a ellos.
  const [hayArriba, fijarHayArriba] = useState(false);
  const medir = useCallback(() => fijarHayArriba((pila.current?.scrollTop ?? 0) > 8), []);
  useLayoutEffect(() => {
    if (ultimo !== undefined && pila.current) pila.current.scrollTop = pila.current.scrollHeight;
    medir();
  }, [ultimo, medir]);

  return (
    <Contexto value={valor}>
      {children}
      <div
        ref={pila}
        aria-live="polite"
        data-testid="pila-avisos"
        onScroll={medir}
        className="pointer-events-none fixed inset-x-4 bottom-[calc(9rem+env(safe-area-inset-bottom))] z-50 flex max-h-[40dvh] flex-col items-center gap-2 overflow-y-auto overscroll-contain md:inset-x-auto md:right-4 md:bottom-20 md:max-h-[70dvh] md:items-end"
      >
        {hayArriba && avisos.length > 1 ? (
          // El margen negativo lo superpone: aparecer no cambia el alto de la pila.
          <button
            type="button"
            onClick={() => {
              // El botón desaparece al llegar arriba: el foco pasa al aviso más antiguo.
              pila.current
                ?.querySelector<HTMLElement>('[aria-label="Cerrar aviso"]')
                ?.focus({ preventScroll: true });
              if (pila.current) pila.current.scrollTop = 0;
              medir();
            }}
            className="pointer-events-auto sticky top-0 z-10 -mb-13 inline-flex min-h-11 shrink-0 items-center gap-1 self-center rounded-full border border-control bg-elevada px-3 text-xs font-medium shadow-sm md:-mb-10 md:min-h-8"
          >
            <ArrowUp size={14} aria-hidden={true} />
            Ver avisos anteriores
          </button>
        ) : null}
        {avisos.map(({ id, tipo, texto }) => {
          const Icono = ICONOS[tipo];
          return (
            <div
              key={id}
              className="entrar-aviso pointer-events-auto flex max-w-sm shrink-0 items-start gap-2 rounded-md border border-borde bg-elevada px-3 py-2 text-sm shadow-sm"
            >
              <span style={{ color: `var(${COLORES[tipo]})` }}>
                <Icono size={16} aria-hidden={true} />
              </span>
              <span className="min-w-0 break-words">{texto}</span>
              <button
                type="button"
                aria-label="Cerrar aviso"
                onClick={() => fijar((actuales) => actuales.filter((a) => a.id !== id))}
                className="-my-1 -mr-1 inline-flex size-11 shrink-0 items-center justify-center rounded-sm text-secundario hover:text-texto md:size-8"
              >
                <X size={14} aria-hidden={true} />
              </button>
            </div>
          );
        })}
      </div>
    </Contexto>
  );
}

/** Falló un refresco pero hay datos anteriores: se siguen mostrando y se puede reintentar. */
export function AvisoDesactualizado({
  error,
  onReintentar,
}: {
  error: unknown;
  onReintentar: () => void;
}) {
  const sinConexion = useSinConexion();
  // Si el marco ya dice que no hay servidor, no se repite aquí.
  if (sinConexion && error instanceof ErrorApi && error.codigo === "sin_conexion") return null;
  return (
    <AvisoEnLinea tipo="error">
      <p>No se pudo actualizar; se muestran los últimos datos. {mensajeDeError(error)}</p>
      <Boton className="mt-2" onClick={onReintentar}>
        Reintentar
      </Boton>
    </AvisoEnLinea>
  );
}

/** Aviso en línea (dentro de un diálogo o de la página). */
export function AvisoEnLinea({
  tipo,
  children,
  className = "",
}: {
  tipo: TipoAviso;
  children: ReactNode;
  className?: string;
}) {
  const Icono = ICONOS[tipo];
  return (
    <div
      role={tipo === "error" ? "alert" : "status"}
      className={`flex items-start gap-2 rounded-sm border bg-superficie px-3 py-2 text-sm ${className}`}
      // Borde completo teñido; el icono y el texto dicen el tipo.
      style={{ borderColor: `color-mix(in oklab, var(${COLORES[tipo]}) 50%, var(--borde))` }}
    >
      <span style={{ color: `var(${COLORES[tipo]})` }} className="mt-0.5 shrink-0">
        <Icono size={16} aria-hidden={true} />
      </span>
      <div className="min-w-0 break-words">{children}</div>
    </div>
  );
}
