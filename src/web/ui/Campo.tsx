import type { InputHTMLAttributes, ReactNode, Ref, TextareaHTMLAttributes } from "react";

const BASE =
  "w-full rounded-sm border border-control bg-superficie px-3 py-2 text-base text-texto placeholder:text-secundario md:text-sm read-only:bg-fondo read-only:text-secundario";

export function Entrada({
  className = "",
  ref,
  ...resto
}: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input ref={ref} className={`${BASE} min-h-11 md:min-h-8 ${className}`} {...resto} />;
}

export function AreaTexto({
  className = "",
  ref,
  ...resto
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { ref?: Ref<HTMLTextAreaElement> }) {
  return (
    <textarea ref={ref} className={`${BASE} resize-y leading-relaxed ${className}`} {...resto} />
  );
}

interface PropsCampo {
  id: string;
  etiqueta: string;
  ayuda?: ReactNode;
  /** A la derecha de la etiqueta (por ejemplo, un contador). */
  extra?: ReactNode;
  error?: string | null;
  children: ReactNode;
}

/** Etiqueta, control y ayuda; el control debe usar el mismo `id`. */
export function Campo({ id, etiqueta, ayuda, extra, error, children }: PropsCampo) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-secundario">
          {etiqueta}
        </label>
        {extra}
      </div>
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-xs text-problema">
          {error}
        </p>
      ) : null}
      {ayuda ? (
        <p id={`${id}-ayuda`} className="text-xs text-secundario">
          {ayuda}
        </p>
      ) : null}
    </div>
  );
}

interface PropsCasilla {
  id: string;
  etiqueta: ReactNode;
  marcada: boolean;
  onCambiar: (marcada: boolean) => void;
  /** Solo lectura sin `disabled`: se ve y se lee con normalidad, pero no cambia. */
  soloLectura?: boolean;
  descripcion?: string;
}

export function Casilla({
  id,
  etiqueta,
  marcada,
  onCambiar,
  soloLectura,
  descripcion,
}: PropsCasilla) {
  return (
    <label htmlFor={id} className="flex min-h-11 cursor-pointer items-start gap-2 py-1 md:min-h-6">
      <input
        id={id}
        type="checkbox"
        checked={marcada}
        aria-readonly={soloLectura || undefined}
        onClick={soloLectura ? (e) => e.preventDefault() : undefined}
        onChange={(e) => {
          if (!soloLectura) onCambiar(e.target.checked);
        }}
        className="mt-0.5 size-4 shrink-0 accent-[var(--acento)]"
      />
      <span className="text-sm">
        {etiqueta}
        {descripcion ? <span className="block text-xs text-secundario">{descripcion}</span> : null}
      </span>
    </label>
  );
}
