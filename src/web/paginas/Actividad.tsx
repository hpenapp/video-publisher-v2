import { Activity, ChevronRight } from "lucide-react";
import { Link, useSearchParams } from "react-router";
import { formatearFechaHora } from "../../compartido/fechas.ts";
import { mensajeDeError } from "../api/cliente.ts";
import { useBitacora, useEpisodios } from "../api/consultas.ts";
import type { Evento } from "../api/tipos.ts";
import { AvisoDesactualizado, AvisoEnLinea } from "../ui/Avisos.tsx";
import { Boton } from "../ui/Boton.tsx";
import { Esqueleto } from "../ui/Esqueleto.tsx";
import { IconoRed } from "../ui/IconoRed.tsx";
import { Vacio } from "../ui/Vacio.tsx";
import {
  detalleComoTexto,
  EVENTOS_V2,
  frase,
  nombreDeActor,
  nombreDeEvento,
} from "./frasesBitacora.ts";

const SELECTOR =
  "w-full min-h-11 rounded-sm border border-control bg-superficie px-2 text-base text-texto md:min-h-8 md:text-sm";

function FilaEvento({ evento }: { evento: Evento }) {
  return (
    <li className="rounded-md border border-borde bg-superficie p-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span
          className={`rounded-sm px-1.5 py-0.5 text-xs font-medium ${evento.origen === "v1" ? "bg-fondo text-secundario" : "bg-elevada text-acento"}`}
        >
          {evento.origen}
        </span>
        <span className="min-w-0 flex-1 basis-56 text-sm font-medium break-words">
          {frase(evento)}
        </span>
        <time dateTime={evento.ts} className="text-xs text-secundario tabular-nums">
          {formatearFechaHora(evento.ts)}
        </time>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-secundario">
        {evento.actor ? <span>Por {nombreDeActor(evento.actor)}</span> : null}
        {evento.episodioId ? (
          <Link
            to={`/estudio/${encodeURIComponent(evento.episodioId)}${evento.red ? `?red=${evento.red}` : ""}`}
            className="inline-flex min-h-11 items-center gap-1 text-acento underline md:min-h-0"
          >
            {evento.red ? <IconoRed red={evento.red} tamano={12} /> : null}
            Abrir {evento.episodioId}
          </Link>
        ) : null}
      </div>
      <details className="group mt-1">
        <summary className="flex min-h-11 w-full cursor-pointer list-none items-center gap-1 rounded-sm text-xs font-medium text-acento hover:bg-fondo md:min-h-7 [&::-webkit-details-marker]:hidden">
          <ChevronRight
            size={14}
            aria-hidden={true}
            className="transition-transform duration-100 group-open:rotate-90"
          />
          Detalle
        </summary>
        {/* Texto plano: nunca HTML, aunque el dato venga de un archivo externo. */}
        <pre className="mt-1 max-h-64 overflow-auto rounded-sm bg-fondo p-2 text-xs break-all whitespace-pre-wrap">
          {detalleComoTexto(evento.datos)}
        </pre>
      </details>
    </li>
  );
}

/** Bitácora de v1 y v2, de la más reciente a la más antigua. */
export function PaginaActividad() {
  const [params, fijarParams] = useSearchParams();
  const episodio = params.get("episodio") ?? "";
  const evento = params.get("evento") ?? "";
  const bitacora = useBitacora(episodio, evento);
  const episodios = useEpisodios();

  function cambiar(campo: "episodio" | "evento", valor: string) {
    const nuevos = new URLSearchParams(params);
    if (valor === "") nuevos.delete(campo);
    else nuevos.set(campo, valor);
    fijarParams(nuevos);
  }

  const eventos = bitacora.data?.pages.flatMap((pagina) => pagina.eventos) ?? [];
  const nombresExtra = [...new Set(eventos.map((e) => e.evento))].filter(
    (nombre) => !(EVENTOS_V2 as readonly string[]).includes(nombre),
  );

  return (
    <div className="flex flex-col gap-3 p-4">
      <h1 className="text-base font-semibold">Actividad</h1>
      <search aria-label="Filtros de la bitácora" className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-40 flex-1 flex-col gap-1 text-xs font-medium text-secundario">
          <label htmlFor="actividad-episodio">Episodio</label>
          <select
            id="actividad-episodio"
            className={SELECTOR}
            value={episodio}
            onChange={(e) => cambiar("episodio", e.target.value)}
          >
            <option value="">Todos</option>
            {(episodios.data?.episodios ?? []).map((e) => (
              <option key={e.id} value={e.id}>
                {e.id}
              </option>
            ))}
            {episodio !== "" &&
            !(episodios.data?.episodios ?? []).some((e) => e.id === episodio) ? (
              <option value={episodio}>{episodio}</option>
            ) : null}
          </select>
        </div>
        <div className="flex min-w-40 flex-1 flex-col gap-1 text-xs font-medium text-secundario">
          <label htmlFor="actividad-evento">Tipo de evento</label>
          <select
            id="actividad-evento"
            className={SELECTOR}
            value={evento}
            onChange={(e) => cambiar("evento", e.target.value)}
          >
            <option value="">Todos</option>
            {EVENTOS_V2.map((nombre) => (
              <option key={nombre} value={nombre}>
                {nombreDeEvento(nombre)}
              </option>
            ))}
            {[
              ...nombresExtra,
              ...(evento !== "" &&
              !(EVENTOS_V2 as readonly string[]).includes(evento) &&
              !nombresExtra.includes(evento)
                ? [evento]
                : []),
            ].map((nombre) => (
              <option key={nombre} value={nombre}>
                {nombreDeEvento(nombre)}
              </option>
            ))}
          </select>
        </div>
        {episodio !== "" || evento !== "" ? (
          <Boton variante="fantasma" onClick={() => fijarParams(new URLSearchParams())}>
            Limpiar filtros
          </Boton>
        ) : null}
      </search>

      {bitacora.isPending ? (
        <div className="flex flex-col gap-2" role="status" aria-label="Cargando la bitácora">
          {[0, 1, 2, 3].map((i) => (
            <Esqueleto key={i} className="h-16 w-full" />
          ))}
        </div>
      ) : bitacora.isError && !bitacora.data ? (
        <div className="flex flex-col gap-2">
          <AvisoEnLinea tipo="error">{mensajeDeError(bitacora.error)}</AvisoEnLinea>
          <div>
            <Boton onClick={() => void bitacora.refetch()}>Reintentar</Boton>
          </div>
        </div>
      ) : eventos.length === 0 ? (
        <Vacio
          icono={Activity}
          titulo="Sin actividad"
          descripcion={
            episodio !== "" || evento !== ""
              ? "Ningún evento coincide con los filtros."
              : "Aquí se verá todo lo que pase con los episodios, de v1 y de esta app."
          }
        />
      ) : (
        <>
          {bitacora.isError ? (
            <AvisoDesactualizado
              error={bitacora.error}
              onReintentar={() =>
                void (bitacora.isFetchNextPageError ? bitacora.fetchNextPage() : bitacora.refetch())
              }
            />
          ) : null}
          <ul className="flex flex-col gap-2" aria-label="Eventos">
            {eventos.map((e) => (
              <FilaEvento key={e.id} evento={e} />
            ))}
          </ul>
          {bitacora.hasNextPage ? (
            <div className="flex justify-center">
              <Boton
                onClick={() => void bitacora.fetchNextPage()}
                cargando={bitacora.isFetchingNextPage}
              >
                Cargar más
              </Boton>
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
