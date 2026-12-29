interface Props {
  className?: string;
  /** Texto para lectores de pantalla. */
  etiqueta?: string;
}

export function Esqueleto({ className = "h-4 w-full", etiqueta }: Props) {
  return (
    <div
      aria-hidden={etiqueta ? undefined : true}
      role={etiqueta ? "status" : undefined}
      className={`animate-pulse rounded-sm bg-borde ${className}`}
    >
      {etiqueta ? <span className="sr-only">{etiqueta}</span> : null}
    </div>
  );
}
