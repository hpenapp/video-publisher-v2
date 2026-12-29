import { CalendarClock, MessageSquareWarning } from "lucide-react";
import { textoCompleto } from "../../compartido/contadores.ts";
import { formatearFechaHora } from "../../compartido/fechas.ts";
import { NOMBRES_RED, REDES } from "../../compartido/redes.ts";
import type { EntranteVista } from "../api/tipos.ts";
import { VistaPrevia } from "../estudio/VistaPrevia.tsx";
import { Boton } from "../ui/Boton.tsx";
import { Casilla } from "../ui/Campo.tsx";
import { IconoRed } from "../ui/IconoRed.tsx";

interface Props {
  entrante: EntranteVista;
  seleccionado: boolean;
  onSeleccionar: (marcado: boolean) => void;
  onAceptar: () => void;
  onDevolver: () => void;
}

/** Un episodio por revisar: video y portada, textos por red y las dos salidas. */
export function TarjetaEntrante({
  entrante,
  seleccionado,
  onSeleccionar,
  onAceptar,
  onDevolver,
}: Props) {
  const previa = {
    id: entrante.id,
    videoSha256: entrante.videoSha256,
    medios: entrante.medios,
    portadaSha256: entrante.portadaSha256,
    portada: entrante.medios.portada ? "portada" : null,
  };
  return (
    <li
      aria-label={entrante.id}
      className="grid gap-4 rounded-md border border-borde bg-superficie p-3 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]"
    >
      <VistaPrevia episodio={previa} base="/media/entrantes" compacta />
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="text-base font-semibold wrap-anywhere">{entrante.id}</h3>
            <p className="flex items-center gap-1 text-xs text-secundario">
              <CalendarClock size={12} aria-hidden={true} />
              Fecha propuesta: {formatearFechaHora(entrante.fechaPropuesta)}
            </p>
          </div>
          <Casilla
            id={`sel-${entrante.id}`}
            etiqueta={`Elegir ${entrante.id}`}
            marcada={seleccionado}
            onCambiar={onSeleccionar}
          />
        </div>

        {entrante.nota ? (
          <p
            role="note"
            className="flex gap-2 rounded-sm border border-borde bg-fondo p-2 text-sm text-atencion"
          >
            <MessageSquareWarning size={16} aria-hidden={true} className="mt-0.5 shrink-0" />
            <span className="min-w-0 wrap-anywhere">
              <span className="font-medium">Devuelto antes, ahora con versión nueva: </span>
              {entrante.nota}
            </span>
          </p>
        ) : null}

        <details className="rounded-sm border border-borde">
          <summary className="min-h-11 cursor-pointer px-3 py-2 text-sm font-medium md:min-h-8 md:py-1.5">
            Textos por red
          </summary>
          <div className="flex flex-col gap-3 border-t border-borde p-3">
            {REDES.map((red) => {
              const { titulo, texto, hashtags } = entrante.redes[red];
              return (
                <section key={red} aria-label={`Texto de ${NOMBRES_RED[red]}`} className="text-sm">
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold text-secundario">
                    <IconoRed red={red} tamano={14} />
                    {NOMBRES_RED[red]}
                  </h4>
                  {titulo ? <p className="font-medium wrap-anywhere">{titulo}</p> : null}
                  <p className="whitespace-pre-wrap wrap-anywhere">
                    {textoCompleto(red, texto, hashtags)}
                  </p>
                </section>
              );
            })}
          </div>
        </details>

        <div className="flex flex-wrap gap-2">
          <Boton variante="primario" onClick={onAceptar}>
            Aceptar
          </Boton>
          <Boton onClick={onDevolver}>Devolver</Boton>
        </div>
      </div>
    </li>
  );
}
