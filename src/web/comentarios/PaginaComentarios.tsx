import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, Info, MessageCircle } from "lucide-react";
import { useState } from "react";
import { useSearchParams } from "react-router";
import type { Comentario, EstadoComentariosRed } from "../../compartido/comentarios.ts";
import { NOMBRES_RED, REDES, type Red } from "../../compartido/redes.ts";
import { api, mensajeDeError } from "../api/cliente.ts";
import { claves, useComentarios } from "../api/consultas.ts";
import { AvisoEnLinea } from "../ui/Avisos.tsx";
import { Boton } from "../ui/Boton.tsx";
import { Esqueleto } from "../ui/Esqueleto.tsx";
import { IconoRed } from "../ui/IconoRed.tsx";
import { Vacio } from "../ui/Vacio.tsx";
import { DialogoResponder } from "./DialogoResponder.tsx";
import { textoSeguro } from "./texto.ts";

const SELECTOR =
  "w-full min-h-11 rounded-sm border border-borde bg-superficie px-2 text-base text-texto md:min-h-8 md:text-sm";

const esRed = (valor: string | null): valor is Red => REDES.some((r) => r === valor);

const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-MX", {
    timeZone: "America/Mexico_City",
    dateStyle: "medium",
    timeStyle: "short",
  });

/** Una limitación de la conexión se explica; no se trata como un fallo. */
function EstadoRedes({ estados }: { estados: readonly EstadoComentariosRed[] }) {
  const avisos = estados.filter((e) => e.estado !== "ok");
  if (avisos.length === 0) return null;
  return (
    <ul aria-label="Estado de los comentarios por red" className="flex flex-col gap-2">
      {avisos.map((e) => (
        <li
          key={e.red}
          className="flex items-start gap-2 rounded-sm border border-borde bg-superficie p-2 text-sm"
        >
          {e.estado === "limitacion" ? (
            <Info size={16} aria-hidden={true} className="mt-0.5 shrink-0 text-aprobado" />
          ) : (
            <CircleAlert size={16} aria-hidden={true} className="mt-0.5 shrink-0 text-atencion" />
          )}
          <span>
            <strong>{NOMBRES_RED[e.red]}:</strong> {textoSeguro(e.mensaje)}
            {e.estado === "error" ? " Se reintenta más tarde." : ""}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Tarjeta({
  comentario,
  onResponder,
  onLeido,
}: {
  comentario: Comentario;
  onResponder: (c: Comentario) => void;
  onLeido: (id: string) => void;
}) {
  return (
    <li
      className="flex flex-col gap-1 rounded-sm border border-borde bg-superficie p-2"
      style={comentario.leido ? undefined : { borderLeft: "3px solid var(--acento)" }}
    >
      <p className="flex flex-wrap items-center gap-x-2 text-xs text-secundario">
        <span className="font-semibold text-texto">@{textoSeguro(comentario.autor)}</span>
        <span>{fecha(comentario.publicadoEn)}</span>
        {comentario.leido ? null : <span className="font-medium text-acento">Nuevo</span>}
      </p>
      <p className="text-sm break-words whitespace-pre-wrap">{textoSeguro(comentario.texto)}</p>
      {comentario.respondidoEn ? (
        <p className="flex items-start gap-1 text-xs text-secundario">
          <CircleCheck size={14} aria-hidden={true} className="mt-0.5 shrink-0 text-publicado" />
          <span className="break-words whitespace-pre-wrap">
            Respondido el {fecha(comentario.respondidoEn)}
            {comentario.respuesta ? `: ${textoSeguro(comentario.respuesta)}` : "."}
          </span>
        </p>
      ) : (
        <div className="flex flex-wrap gap-1">
          <Boton
            aria-label={`Responder a @${textoSeguro(comentario.autor)}`}
            onClick={() => onResponder(comentario)}
          >
            Responder
          </Boton>
          {comentario.leido ? null : (
            <Boton
              variante="fantasma"
              aria-label={`Marcar como leído el comentario de @${textoSeguro(comentario.autor)}`}
              onClick={() => onLeido(comentario.id)}
            >
              Marcar leído
            </Boton>
          )}
        </div>
      )}
    </li>
  );
}

/** Comentarios de terceros en Instagram y TikTok, por episodio y red. */
export function PaginaComentarios() {
  const [params, fijarParams] = useSearchParams();
  const todos = params.get("ver") === "todos";
  const red = esRed(params.get("red")) ? (params.get("red") as Red) : undefined;
  const consulta = useComentarios({ sinResponder: !todos, ...(red ? { red } : {}) });
  const cliente = useQueryClient();
  const [destino, fijarDestino] = useState<Comentario | null>(null);
  const leidos = useMutation({
    mutationFn: (ids?: string[]) => api.marcarComentariosLeidos(ids),
    onSuccess: () => cliente.invalidateQueries({ queryKey: claves.comentariosTodos }),
  });

  function cambiar(campo: "ver" | "red", valor: string) {
    const nuevos = new URLSearchParams(params);
    if (valor === "") nuevos.delete(campo);
    else nuevos.set(campo, valor);
    fijarParams(nuevos, { replace: true });
  }

  const bandeja = consulta.data;
  // Por episodio y, dentro, por red; los más recientes primero.
  const grupos = new Map<string, Comentario[]>();
  for (const c of bandeja?.comentarios ?? []) {
    const clave = `${c.episodioId}\u0000${c.red}`;
    grupos.set(clave, [...(grupos.get(clave) ?? []), c]);
  }

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-base font-semibold">Comentarios</h1>
        {bandeja && bandeja.noLeidos > 0 ? (
          <Boton onClick={() => leidos.mutate(undefined)} cargando={leidos.isPending}>
            Marcar todo como leído ({bandeja.noLeidos})
          </Boton>
        ) : null}
      </div>
      <search aria-label="Filtros de comentarios" className="flex flex-wrap items-end gap-2">
        <div className="flex min-w-40 flex-1 flex-col gap-1 text-xs font-medium text-secundario">
          <label htmlFor="comentarios-ver">Mostrar</label>
          <select
            id="comentarios-ver"
            className={SELECTOR}
            value={todos ? "todos" : ""}
            onChange={(e) => cambiar("ver", e.target.value)}
          >
            <option value="">Sin responder</option>
            <option value="todos">Todos</option>
          </select>
        </div>
        <div className="flex min-w-40 flex-1 flex-col gap-1 text-xs font-medium text-secundario">
          <label htmlFor="comentarios-red">Red</label>
          <select
            id="comentarios-red"
            className={SELECTOR}
            value={red ?? ""}
            onChange={(e) => cambiar("red", e.target.value)}
          >
            <option value="">Todas las redes</option>
            {(["instagram", "tiktok"] as const).map((r) => (
              <option key={r} value={r}>
                {NOMBRES_RED[r]}
              </option>
            ))}
          </select>
        </div>
      </search>

      {consulta.isPending ? (
        <Esqueleto className="h-32 w-full" etiqueta="Cargando comentarios" />
      ) : null}
      {consulta.isError ? (
        <AvisoEnLinea tipo="error">{mensajeDeError(consulta.error)}</AvisoEnLinea>
      ) : null}
      {leidos.isError ? (
        <AvisoEnLinea tipo="error">{mensajeDeError(leidos.error)}</AvisoEnLinea>
      ) : null}

      {bandeja ? (
        <>
          <EstadoRedes estados={bandeja.estados} />
          {grupos.size === 0 ? (
            <Vacio
              icono={MessageCircle}
              titulo={todos ? "Todavía no hay comentarios" : "No hay comentarios sin responder"}
              descripcion="Los comentarios de Instagram y TikTok llegan con hasta 10 minutos de retraso y solo se leen con la publicación real y Zernio."
            />
          ) : (
            [...grupos.entries()].map(([clave, lista]) => {
              const [episodioId = "", redGrupo = "instagram"] = clave.split("\u0000");
              return (
                <section
                  key={clave}
                  aria-label={`Comentarios de ${episodioId} en ${NOMBRES_RED[redGrupo as Red]}`}
                  className="flex flex-col gap-1.5"
                >
                  <h2 className="flex items-center gap-2 text-xs font-semibold text-secundario uppercase">
                    <IconoRed red={redGrupo as Red} />
                    {episodioId} · {NOMBRES_RED[redGrupo as Red]} ({lista.length})
                  </h2>
                  <ul className="flex flex-col gap-1.5">
                    {lista.map((c) => (
                      <Tarjeta
                        key={c.id}
                        comentario={c}
                        onResponder={fijarDestino}
                        onLeido={(id) => leidos.mutate([id])}
                      />
                    ))}
                  </ul>
                </section>
              );
            })
          )}
        </>
      ) : null}
      <DialogoResponder comentario={destino} onCerrar={() => fijarDestino(null)} />
    </div>
  );
}
