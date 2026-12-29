import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChartNoAxesColumn, CircleAlert, Hourglass, Link2, RefreshCw } from "lucide-react";
import { useRef, useState } from "react";
import { useSearchParams } from "react-router";
import { RANGOS_DIAS } from "../../compartido/metricas.ts";
import { NOMBRES_RED, REDES, type Red } from "../../compartido/redes.ts";
import { api, mensajeDeError } from "../api/cliente.ts";
import { claves, useMetricas } from "../api/consultas.ts";
import type { RangoDias, RedMetricas, ResultadoActualizarMetricas } from "../api/tipos.ts";
import { AvisoEnLinea } from "../ui/Avisos.tsx";
import { Boton } from "../ui/Boton.tsx";
import { Esqueleto } from "../ui/Esqueleto.tsx";
import { IconoRed } from "../ui/IconoRed.tsx";
import { Vacio } from "../ui/Vacio.tsx";
import { MejoresHoras } from "./MejoresHoras.tsx";
import { TablaEpisodios } from "./TablaEpisodios.tsx";
import { Tarjetas } from "./Tarjetas.tsx";
import { redesConDatos, serieDe, totalesDe } from "./tendencia.ts";
import { VincularExternos } from "./VincularExternos.tsx";

const SELECTOR =
  "w-full min-h-11 rounded-sm border border-borde bg-superficie px-2 text-base text-texto md:min-h-8 md:text-sm";

const esRango = (valor: number): valor is RangoDias =>
  (RANGOS_DIAS as readonly number[]).includes(valor);
const esRed = (valor: string | null): valor is Red => REDES.some((r) => r === valor);

/** Qué pasa con cada red: con datos, sin permiso, con error o sin datos todavía. */
function EstadoRedes({ redes }: { redes: readonly RedMetricas[] }) {
  return (
    <ul
      aria-label="Estado de las métricas por red"
      className="grid gap-2 md:grid-cols-2 xl:grid-cols-4"
    >
      {redes.map((red) => (
        <li
          key={red.red}
          className="flex flex-col gap-1 rounded-md border border-borde bg-superficie p-3"
        >
          <span className="flex items-center gap-2 text-sm font-semibold">
            <IconoRed red={red.red} />
            {NOMBRES_RED[red.red]}
          </span>
          {red.publicadas === 0 ? (
            <span className="text-xs text-secundario">Sin publicaciones todavía.</span>
          ) : red.estado === "ok" ? (
            <span className="text-xs text-secundario">
              {red.medidas} de {red.publicadas} publicaciones medidas.
            </span>
          ) : red.estado === "sin_permiso" ? (
            <span className="flex items-start gap-1 text-xs font-medium text-problema">
              <CircleAlert size={14} aria-hidden={true} className="mt-0.5 shrink-0" />
              <span>Sin permiso{red.mensaje ? `: ${red.mensaje}` : "."}</span>
            </span>
          ) : red.estado === "error" ? (
            <span className="text-xs text-atencion">
              No se pudo leer{red.mensaje ? `: ${red.mensaje}` : "."} Se reintenta más tarde.
            </span>
          ) : (
            <span className="flex items-start gap-1 text-xs text-secundario">
              <Hourglass size={14} aria-hidden={true} className="mt-0.5 shrink-0" />
              <span>
                Sin datos todavía: las redes tardan un rato en entregar los primeros números.
              </span>
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function textoDeResultado({ lecturas, modo }: ResultadoActualizarMetricas): string {
  if (modo === "desactivada") return "Publicación desactivada: no se consultan las redes.";
  if (lecturas === 0) return "Sin publicaciones que consultar.";
  if (lecturas === 1) return "Se consultó 1 publicación.";
  return `Se consultaron ${lecturas} publicaciones.`;
}

/** Cifras, tendencia y mejores horas de lo ya publicado. */
export function PaginaAnalytics() {
  const [params, fijarParams] = useSearchParams();
  const pedido = Number(params.get("dias"));
  const dias: RangoDias = esRango(pedido) ? pedido : 30;
  const red = esRed(params.get("red")) ? (params.get("red") as Red) : null;
  const consulta = useMetricas(dias);
  const cliente = useQueryClient();
  const [vinculando, fijarVinculando] = useState(false);
  // Guarda síncrona: dos clics seguidos caben antes de que React pinte `isPending`.
  const enVuelo = useRef(false);
  const actualizar = useMutation({
    mutationFn: (redElegida: Red | undefined) => api.actualizarMetricas(redElegida),
    onSuccess: () =>
      Promise.all([
        cliente.invalidateQueries({ queryKey: claves.metricasTodas }),
        cliente.invalidateQueries({ queryKey: claves.resumen }),
        cliente.invalidateQueries({ queryKey: claves.embudo }),
      ]),
    onSettled: () => {
      enVuelo.current = false;
    },
  });

  function pulsarActualizar() {
    if (enVuelo.current) return;
    enVuelo.current = true;
    actualizar.mutate(red ?? undefined);
  }

  function cambiar(campo: "dias" | "red", valor: string) {
    const nuevos = new URLSearchParams(params);
    if (valor === "") nuevos.delete(campo);
    else nuevos.set(campo, valor);
    fijarParams(nuevos, { replace: true });
  }

  const panel = consulta.data;
  const conDatos = panel ? redesConDatos(panel, red) : [];
  const sinPublicaciones = panel ? panel.redes.every((r) => r.publicadas === 0) : false;

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-base font-semibold">Analytics</h1>
        <div className="flex flex-wrap items-center gap-2">
          <Boton
            variante="secundario"
            icono={<Link2 size={16} aria-hidden={true} />}
            onClick={() => fijarVinculando(true)}
          >
            Vincular externos
          </Boton>
          <Boton
            icono={<RefreshCw size={16} aria-hidden={true} />}
            cargando={actualizar.isPending}
            onClick={pulsarActualizar}
          >
            Actualizar métricas
          </Boton>
        </div>
      </div>
      <VincularExternos abierto={vinculando} onCerrar={() => fijarVinculando(false)} />
      {actualizar.isSuccess ? (
        <p role="status" className="text-xs text-secundario">
          {textoDeResultado(actualizar.data)}
        </p>
      ) : null}
      {actualizar.isError ? (
        <AvisoEnLinea tipo="error">{mensajeDeError(actualizar.error)}</AvisoEnLinea>
      ) : null}
      <search aria-label="Filtros de Analytics" className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-40 flex-1 flex-col gap-1 text-xs font-medium text-secundario">
          <label htmlFor="analytics-rango">Rango</label>
          <select
            id="analytics-rango"
            className={SELECTOR}
            value={dias}
            onChange={(e) => cambiar("dias", e.target.value)}
          >
            {RANGOS_DIAS.map((n) => (
              <option key={n} value={n}>
                Últimos {n} días
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-w-40 flex-1 flex-col gap-1 text-xs font-medium text-secundario">
          <label htmlFor="analytics-red">Red</label>
          <select
            id="analytics-red"
            className={SELECTOR}
            value={red ?? ""}
            onChange={(e) => cambiar("red", e.target.value)}
          >
            <option value="">Todas las redes</option>
            {REDES.map((r) => (
              <option key={r} value={r}>
                {NOMBRES_RED[r]}
              </option>
            ))}
          </select>
        </div>
      </search>

      {consulta.isPending ? (
        <Esqueleto className="h-32 w-full" etiqueta="Cargando métricas" />
      ) : null}
      {consulta.isError ? (
        <AvisoEnLinea tipo="error">{mensajeDeError(consulta.error)}</AvisoEnLinea>
      ) : null}

      {panel ? (
        sinPublicaciones ? (
          <Vacio
            icono={ChartNoAxesColumn}
            titulo="Todavía no hay publicaciones que medir"
            descripcion="Cuando un episodio esté publicado en una red, aquí aparecerán sus vistas, me gusta, comentarios y compartidos."
          />
        ) : (
          <>
            {conDatos.length > 0 ? (
              <Tarjetas
                dias={dias}
                totales={totalesDe(conDatos)}
                serie={serieDe(conDatos)}
                excluidas={conDatos.reduce((n, r) => n + r.excluidas, 0)}
              />
            ) : (
              <Vacio
                icono={Hourglass}
                titulo="Sin datos todavía"
                descripcion={
                  red
                    ? `${NOMBRES_RED[red]} aún no entrega métricas; mira el estado de abajo.`
                    : "Ninguna red ha entregado métricas aún; mira el estado de cada una abajo."
                }
              />
            )}
            <section aria-labelledby="titulo-estado" className="flex flex-col gap-2">
              <h2 id="titulo-estado" className="text-sm font-semibold">
                Estado por red
              </h2>
              <EstadoRedes redes={red ? panel.redes.filter((r) => r.red === red) : panel.redes} />
            </section>
            <section aria-labelledby="titulo-episodios" className="flex flex-col gap-2">
              <h2 id="titulo-episodios" className="text-sm font-semibold">
                Por episodio
              </h2>
              <TablaEpisodios
                filas={
                  red
                    ? panel.episodios
                        .map((f) => ({
                          ...f,
                          redes: f.redes.filter((c) => c.red === red),
                          mejorRed: null,
                        }))
                        .filter((f) => f.redes.length > 0)
                    : panel.episodios
                }
              />
            </section>
          </>
        )
      ) : null}
      <MejoresHoras />
    </div>
  );
}
