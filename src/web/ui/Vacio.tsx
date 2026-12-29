import type { ComponentType, ReactNode } from "react";

interface Props {
  icono?: ComponentType<{ size?: number; "aria-hidden"?: boolean }>;
  titulo: string;
  descripcion?: ReactNode;
  accion?: ReactNode;
  className?: string;
}

export function Vacio({ icono: Icono, titulo, descripcion, accion, className = "" }: Props) {
  return (
    <div className={`flex flex-col items-center gap-2 px-4 py-10 text-center ${className}`}>
      {Icono ? (
        <span className="text-secundario">
          <Icono size={28} aria-hidden={true} />
        </span>
      ) : null}
      <h2 className="text-sm font-semibold">{titulo}</h2>
      {descripcion ? <p className="max-w-prose text-sm text-secundario">{descripcion}</p> : null}
      {accion}
    </div>
  );
}
