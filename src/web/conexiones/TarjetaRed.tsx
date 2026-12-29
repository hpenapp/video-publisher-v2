import {
  Check,
  ChevronRight,
  CircleCheck,
  CircleDashed,
  CircleX,
  TriangleAlert,
  X,
} from "lucide-react";
import { NOMBRES_RED } from "../../compartido/redes.ts";
import type { Conexion } from "../api/tipos.ts";
import { Boton } from "../ui/Boton.tsx";
import { IconoRed } from "../ui/IconoRed.tsx";

const ESTADOS = {
  listo: { etiqueta: "Listo", icono: CircleCheck, color: "--publicado" },
  parcial: { etiqueta: "Parcial", icono: TriangleAlert, color: "--atencion" },
  falta: { etiqueta: "Falta", icono: CircleX, color: "--problema" },
} as const;

const SIN_CONFIGURAR = { etiqueta: "Sin configurar", icono: CircleDashed, color: "--secundario" };

interface Props {
  conexion: Conexion;
  /** En simulador no hacen falta credenciales: se informa sin alarma. */
  simulador: boolean;
  /** Comprobar contra la plataforma solo existe en modo real. */
  puedeComprobar: boolean;
  comprobando: boolean;
  onComprobar: () => void;
}

/** Estado de una red: qué variables hay (solo el nombre, nunca el valor), cómo conectarla y sus límites. */
export function TarjetaRed({
  conexion,
  simulador,
  puedeComprobar,
  comprobando,
  onComprobar,
}: Props) {
  const neutro = simulador && conexion.estado === "falta";
  const { etiqueta, icono: Icono, color } = neutro ? SIN_CONFIGURAR : ESTADOS[conexion.estado];
  const titulo = `conexion-${conexion.red}`;
  return (
    <section
      aria-labelledby={titulo}
      data-red={conexion.red}
      className="flex flex-col gap-3 rounded-md border border-borde bg-superficie p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <IconoRed red={conexion.red} tamano={20} />
        <h3 id={titulo} className="text-sm font-semibold">
          {NOMBRES_RED[conexion.red]}
        </h3>
        <span
          className="ml-auto inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-medium"
          style={{
            color: `var(${color})`,
            background: `color-mix(in oklab, var(${color}) 12%, transparent)`,
          }}
        >
          <Icono size={12} aria-hidden={true} />
          {etiqueta}
        </span>
      </div>

      <ul className="flex flex-col gap-1" aria-label={`Variables de ${NOMBRES_RED[conexion.red]}`}>
        {conexion.variables.map((variable) => (
          <li key={variable.nombre} className="flex items-center gap-2 text-xs">
            {variable.presente ? (
              <Check size={14} aria-hidden={true} className="shrink-0 text-publicado" />
            ) : (
              <X
                size={14}
                aria-hidden={true}
                className={`shrink-0 ${simulador ? "text-secundario" : "text-problema"}`}
              />
            )}
            <code className="min-w-0 break-all">{variable.nombre}</code>
            <span className="ml-auto shrink-0 text-secundario">
              {variable.presente ? "presente" : "falta"} ·{" "}
              {variable.obligatoria ? "obligatoria" : "opcional"}
            </span>
          </li>
        ))}
      </ul>

      {conexion.comprobacion ? (
        <p
          className={`text-xs ${conexion.comprobacion.ok ? "text-publicado" : "text-problema"}`}
          role="status"
        >
          {conexion.comprobacion.ok ? "Comprobada: " : "No pasó la comprobación: "}
          {conexion.comprobacion.mensaje}
        </p>
      ) : null}

      <details className="group" open={puedeComprobar && conexion.estado !== "listo"}>
        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-xs font-medium md:min-h-0 [&::-webkit-details-marker]:hidden">
          <ChevronRight
            size={14}
            aria-hidden={true}
            className="transition-transform duration-100 group-open:rotate-90"
          />
          Cómo conectarla
        </summary>
        <ol className="mt-1 flex list-decimal flex-col gap-1 pl-5 text-xs text-secundario">
          {conexion.instrucciones.map((paso) => (
            <li key={paso}>{paso}</li>
          ))}
        </ol>
      </details>

      <div>
        <h4 className="mb-0.5 text-xs font-semibold text-secundario">Límites reales</h4>
        <ul className="flex list-disc flex-col gap-0.5 pl-5 text-xs text-secundario">
          {conexion.notas.map((nota) => (
            <li key={nota}>{nota}</li>
          ))}
        </ul>
      </div>

      {puedeComprobar ? (
        <div>
          <Boton
            onClick={onComprobar}
            cargando={comprobando}
            aria-label={`Comprobar ${NOMBRES_RED[conexion.red]}`}
          >
            Comprobar
          </Boton>
        </div>
      ) : null}
    </section>
  );
}
