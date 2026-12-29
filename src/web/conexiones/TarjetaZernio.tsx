import { Check, ChevronRight, CircleCheck, CircleDashed, X } from "lucide-react";
import { NOMBRES_RED } from "../../compartido/redes.ts";
import type { ConexionZernio } from "../api/tipos.ts";
import { IconoRed } from "../ui/IconoRed.tsx";

interface Props {
  zernio: ConexionZernio;
  /** En modo real las cuentas se comprueban con «Comprobar». */
  puedeComprobar: boolean;
}

/**
 * Zernio programa Instagram y TikTok. Solo se muestra el nombre de la variable y si está:
 * nunca su valor.
 */
export function TarjetaZernio({ zernio, puedeComprobar }: Props) {
  const lista = zernio.estado === "listo";
  const Icono = lista ? CircleCheck : CircleDashed;
  return (
    <section
      aria-labelledby="conexion-zernio"
      data-zernio={zernio.estado}
      className="flex flex-col gap-3 rounded-md border border-borde bg-superficie p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 id="conexion-zernio" className="text-sm font-semibold">
          Zernio (Instagram y TikTok)
        </h3>
        <span
          className="ml-auto inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-xs font-medium"
          style={{
            color: `var(${lista ? "--publicado" : "--secundario"})`,
            background: `color-mix(in oklab, var(${lista ? "--publicado" : "--secundario"}) 12%, transparent)`,
          }}
        >
          <Icono size={12} aria-hidden={true} />
          {lista ? "Conectada" : "Sin configurar"}
        </span>
      </div>

      <p className="flex items-center gap-2 text-xs">
        {zernio.variable.presente ? (
          <Check size={14} aria-hidden={true} className="shrink-0 text-publicado" />
        ) : (
          <X size={14} aria-hidden={true} className="shrink-0 text-secundario" />
        )}
        <code>{zernio.variable.nombre}</code>
        <span className="ml-auto text-secundario">
          {zernio.variable.presente ? "presente" : "falta"}
        </span>
      </p>

      {lista ? (
        zernio.cuentas.length > 0 ? (
          <ul className="flex flex-col gap-1" aria-label="Cuentas detectadas en Zernio">
            {zernio.cuentas.map((cuenta) => (
              <li key={cuenta.red} className="flex items-start gap-2 text-xs">
                <IconoRed red={cuenta.red} tamano={14} />
                <span className="font-medium">{NOMBRES_RED[cuenta.red]}</span>
                <span className={cuenta.ok ? "text-publicado" : "text-problema"} role="status">
                  {cuenta.mensaje}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-secundario">
            {puedeComprobar
              ? "Pulsa «Comprobar» para ver qué cuentas hay conectadas en Zernio."
              : "Las cuentas conectadas se comprueban solo en modo real."}
          </p>
        )
      ) : (
        <p className="text-xs text-secundario">
          Sin la clave, Instagram usa la API de Meta (solo «publicar ahora») y TikTok llega al buzón
          del celular.
        </p>
      )}

      <details className="group" open={!lista}>
        <summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 text-xs font-medium md:min-h-0 [&::-webkit-details-marker]:hidden">
          <ChevronRight
            size={14}
            aria-hidden={true}
            className="transition-transform duration-100 group-open:rotate-90"
          />
          Cómo conectar Zernio
        </summary>
        <ol className="mt-1 flex list-decimal flex-col gap-1 pl-5 text-xs text-secundario">
          {zernio.instrucciones.map((paso) => (
            <li key={paso}>{paso}</li>
          ))}
        </ol>
      </details>

      <div>
        <h4 className="mb-0.5 text-xs font-semibold text-secundario">Límites reales</h4>
        <ul className="flex list-disc flex-col gap-0.5 pl-5 text-xs text-secundario">
          {zernio.notas.map((nota) => (
            <li key={nota}>{nota}</li>
          ))}
        </ul>
      </div>
    </section>
  );
}
