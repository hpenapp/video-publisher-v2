import { CircleCheck, TriangleAlert } from "lucide-react";
import { type CampoContado, contar } from "../../compartido/contadores.ts";
import type { Red } from "../../compartido/redes.ts";

const UNIDADES = { puntos: "caracteres", utf16: "unidades UTF-16", bytes: "bytes" } as const;

interface Props {
  red: Red;
  campo: CampoContado;
  /** Para `texto`, el texto completo (texto + hashtags): es lo que cuenta la plataforma. */
  valor: string;
}

/** Cuenta con `contar()` (emojis y Unicode, no `length`) y avisa con icono y texto al excederse. */
export function Contador({ red, campo, valor }: Props) {
  const { usados, maximo, unidad, excede } = contar(red, campo, valor);
  const formato = new Intl.NumberFormat("es-MX");
  return (
    <span
      data-excede={excede}
      className={`inline-flex items-center gap-1 text-xs tabular-nums ${
        excede ? "font-medium text-problema" : "text-secundario"
      }`}
    >
      {excede ? (
        <TriangleAlert size={12} aria-hidden={true} />
      ) : (
        <CircleCheck size={12} aria-hidden={true} />
      )}
      <span>
        {formato.format(usados)} / {formato.format(maximo)} {UNIDADES[unidad]}
      </span>
      {excede ? <span>· excede por {formato.format(usados - maximo)}</span> : null}
    </span>
  );
}
