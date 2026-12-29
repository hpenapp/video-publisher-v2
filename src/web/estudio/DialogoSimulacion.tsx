import { CircleCheck, CircleX, Hand, Info, Send } from "lucide-react";
import { useEffect, useState } from "react";
import { formatearFechaHora } from "../../compartido/fechas.ts";
import { NOMBRES_RED, REDES, type Red } from "../../compartido/redes.ts";
import { api, mensajeDeError } from "../api/cliente.ts";
import type { EpisodioVista, ResultadoSimulacion } from "../api/tipos.ts";
import { AvisoEnLinea } from "../ui/Avisos.tsx";
import { Dialogo } from "../ui/Dialogo.tsx";
import { Esqueleto } from "../ui/Esqueleto.tsx";
import { IconoRed } from "../ui/IconoRed.tsx";
import { AvisoSimulador, useModoPublicacion } from "./AvisoSimulador.tsx";

/** Lo que se haría, red por red: checks, qué se programa, qué queda a mano y qué se omite. */
export function ResumenSimulacion({
  episodio,
  resultado,
}: {
  episodio: EpisodioVista;
  resultado: ResultadoSimulacion;
}) {
  const redes = REDES.filter((red) => resultado.redes[red] !== undefined);
  const modo = useModoPublicacion();
  const nota =
    modo === "simulador" ? " (simulado)" : modo === "desactivada" ? " (desactivada)" : "";
  return (
    <div className="flex flex-col gap-3">
      {resultado.rechazos.map((rechazo) => (
        <AvisoEnLinea key={`${rechazo.red ?? "todas"}-${rechazo.mensaje}`} tipo="error">
          {rechazo.red ? `${NOMBRES_RED[rechazo.red]}: ` : ""}
          {rechazo.mensaje}
        </AvisoEnLinea>
      ))}
      {redes.map((red) => {
        const simulacion = resultado.redes[red];
        if (!simulacion) return null;
        return (
          <section key={red} className="flex flex-col gap-1.5 rounded-sm border border-borde p-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <IconoRed red={red} />
              {NOMBRES_RED[red]}
            </h3>
            <ul className="flex flex-col gap-0.5 text-sm">
              {simulacion.checks.map((check) => (
                <li key={check.texto} className="flex items-start gap-1.5">
                  {check.neutro ? (
                    <Info
                      size={14}
                      aria-hidden={true}
                      className="mt-0.5 shrink-0 text-secundario"
                    />
                  ) : check.ok ? (
                    <CircleCheck
                      size={14}
                      aria-hidden={true}
                      className="mt-0.5 shrink-0 text-publicado"
                    />
                  ) : (
                    <CircleX
                      size={14}
                      aria-hidden={true}
                      className="mt-0.5 shrink-0 text-problema"
                    />
                  )}
                  <span>
                    {check.neutro ? null : (
                      <span className="sr-only">{check.ok ? "Correcto: " : "Falla: "}</span>
                    )}
                    {check.texto}
                  </span>
                </li>
              ))}
            </ul>
            {simulacion.programaEnPlataforma ? (
              <p className="flex items-start gap-1.5 text-sm">
                <Send size={14} aria-hidden={true} className="mt-0.5 shrink-0 text-programado" />
                {nota ? "Se programaría" : "Se programa"} en la plataforma para el{" "}
                {formatearFechaHora(episodio.redes[red].fechaEfectiva)}
                {nota}
              </p>
            ) : null}
            {simulacion.pendientesManuales.length > 0 ? (
              <div className="flex items-start gap-1.5 text-sm">
                <Hand size={14} aria-hidden={true} className="mt-0.5 shrink-0 text-atencion" />
                <div>
                  <p>Queda a mano:</p>
                  <ul className="list-disc pl-4 text-secundario">
                    {simulacion.pendientesManuales.map((pendiente) => (
                      <li key={pendiente}>{pendiente}</li>
                    ))}
                  </ul>
                </div>
              </div>
            ) : null}
          </section>
        );
      })}
      {resultado.omitidas.length > 0 ? (
        <div className="flex flex-col gap-1">
          <h3 className="text-sm font-semibold">Se omiten</h3>
          {resultado.omitidas.map(({ red, motivo }) => (
            <AvisoEnLinea key={red} tipo="info">
              <strong>{NOMBRES_RED[red]}:</strong> {motivo}
            </AvisoEnLinea>
          ))}
        </div>
      ) : null}
    </div>
  );
}

interface Props {
  episodio: EpisodioVista;
  abierto: boolean;
  onCerrar: () => void;
  redes: readonly Red[];
}

/** Simulación (sin red): se calcula al abrir. */
export function DialogoSimulacion({ episodio, abierto, onCerrar, redes }: Props) {
  const [resultado, fijarResultado] = useState<ResultadoSimulacion | null>(null);
  const [error, fijarError] = useState<string | null>(null);

  useEffect(() => {
    if (!abierto) return;
    let vigente = true;
    fijarResultado(null);
    fijarError(null);
    api
      .simular(episodio.id, { redes: [...redes] })
      .then((r) => vigente && fijarResultado(r))
      .catch((causa) => vigente && fijarError(mensajeDeError(causa)));
    return () => {
      vigente = false;
    };
  }, [abierto, episodio.id, redes]);

  return (
    <Dialogo
      abierto={abierto}
      onCambiar={(valor) => !valor && onCerrar()}
      titulo="Simulación"
      descripcion="Así saldría cada red. No se envía nada."
      cancelar="Cerrar"
      ancho="amplio"
    >
      <AvisoSimulador />
      {error ? <AvisoEnLinea tipo="error">{error}</AvisoEnLinea> : null}
      {!resultado && !error ? <Esqueleto className="h-24 w-full" etiqueta="Simulando" /> : null}
      {resultado ? <ResumenSimulacion episodio={episodio} resultado={resultado} /> : null}
    </Dialogo>
  );
}
