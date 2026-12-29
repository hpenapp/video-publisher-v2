import { LoaderCircle } from "lucide-react";
import type { ButtonHTMLAttributes, ReactNode, Ref } from "react";

export type VarianteBoton = "primario" | "secundario" | "fantasma" | "peligro";

const VARIANTES: Record<VarianteBoton, string> = {
  primario: "bg-acento text-sobre-acento border-transparent hover:brightness-110",
  secundario: "bg-superficie text-texto border-borde hover:bg-elevada",
  fantasma: "bg-transparent text-texto border-transparent hover:bg-elevada",
  peligro: "bg-problema text-sobre-acento border-transparent hover:brightness-110",
};

export interface PropsBoton extends ButtonHTMLAttributes<HTMLButtonElement> {
  variante?: VarianteBoton;
  cargando?: boolean;
  icono?: ReactNode;
  ref?: Ref<HTMLButtonElement>;
}

function Giro({ className = "" }: { className?: string }) {
  return <LoaderCircle size={16} className={`animate-spin ${className}`} aria-hidden="true" />;
}

/** En móvil mide al menos 44 px de alto para el dedo. */
export function Boton({
  variante = "secundario",
  cargando = false,
  icono,
  className = "",
  children,
  disabled,
  type = "button",
  ref,
  ...resto
}: PropsBoton) {
  return (
    <button
      ref={ref}
      type={type}
      disabled={disabled || cargando}
      aria-busy={cargando || undefined}
      className={`relative inline-flex min-h-11 items-center justify-center gap-2 rounded-sm border px-3 text-sm font-medium transition-[color,background-color,border-color,filter,scale] duration-100 ease-out enabled:active:brightness-90 motion-safe:enabled:active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 md:min-h-8 ${VARIANTES[variante]} ${className}`}
      {...resto}
    >
      {/* Con icono, el indicador lo sustituye; sin él, va encima del texto: el botón no se ensancha. */}
      {cargando && icono ? <Giro /> : icono}
      {cargando && !icono ? (
        <>
          <Giro className="absolute inset-0 m-auto" />
          <span className="opacity-0">{children}</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
