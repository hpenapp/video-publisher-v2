import { Bell, CircleAlert, CircleCheck, CircleX, Upload } from "lucide-react";
import { Popover } from "radix-ui";
import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { NOMBRES_RED } from "../../compartido/redes.ts";
import { useResumen, useTrabajosTodos } from "../api/consultas.ts";
import type { Trabajo } from "../api/tipos.ts";
import { destinoDeAlerta } from "../panel/Alertas.tsx";
import { useAvisos } from "./Avisos.tsx";

const EN_CURSO: readonly Trabajo["estado"][] = ["pendiente", "en_curso"];
const TERMINADOS: readonly Trabajo["estado"][] = ["exito", "fallido", "incierto"];
const MAXIMO_VISIBLE = 5;

const porcentaje = (t: Trabajo): number | null =>
  t.bytesTotal > 0
    ? Math.round((Math.min(t.bytesEnviados, t.bytesTotal) / t.bytesTotal) * 100)
    : null;

/** Lo que se anuncia cuando un trabajo termina; `null` si no hay nada que decir. */
export function anuncioDeTrabajo(
  trabajo: Trabajo,
): { tipo: "exito" | "error"; texto: string } | null {
  const donde = `${trabajo.episodioId} en ${NOMBRES_RED[trabajo.red]}`;
  if (trabajo.estado === "exito") return { tipo: "exito", texto: `Subida terminada: ${donde}.` };
  if (trabajo.estado === "fallido") return { tipo: "error", texto: `Falló la subida: ${donde}.` };
  if (trabajo.estado === "incierto") {
    return { tipo: "error", texto: `Revisa la plataforma antes de reintentar: ${donde}.` };
  }
  return null;
}

/**
 * Anuncia (aviso con `aria-live="polite"`) cada trabajo que termina mientras la app está abierta.
 * La primera lectura solo registra lo que ya había: no se anuncia el pasado.
 */
export function useAnunciosDeTrabajos(trabajos: readonly Trabajo[] | undefined) {
  const { avisar } = useAvisos();
  const conocidos = useRef<Map<string, Trabajo["estado"]> | null>(null);
  useEffect(() => {
    if (!trabajos) return;
    const anteriores = conocidos.current;
    const ahora = new Map(trabajos.map((t) => [t.id, t.estado]));
    if (anteriores !== null) {
      for (const trabajo of trabajos) {
        const antes = anteriores.get(trabajo.id);
        const terminoAhora = TERMINADOS.includes(trabajo.estado);
        const yaTerminado = antes !== undefined && TERMINADOS.includes(antes);
        if (terminoAhora && !yaTerminado) {
          const anuncio = anuncioDeTrabajo(trabajo);
          if (anuncio) avisar(anuncio.tipo, anuncio.texto);
        }
      }
    }
    conocidos.current = ahora;
  }, [trabajos, avisar]);
}

/** Campana con el total de pendientes: subidas en curso, alertas y lo reciente. */
export function CentroNotificaciones() {
  const trabajos = useTrabajosTodos();
  const resumen = useResumen();
  useAnunciosDeTrabajos(trabajos.data?.trabajos);

  const todos = trabajos.data?.trabajos ?? [];
  const enCurso = todos.filter((t) => EN_CURSO.includes(t.estado));
  const recientes = todos
    .filter((t) => TERMINADOS.includes(t.estado))
    .toSorted((a, b) => (b.terminadoEn ?? b.creadoEn).localeCompare(a.terminadoEn ?? a.creadoEn))
    .slice(0, MAXIMO_VISIBLE);
  const alertas = resumen.data?.alertas ?? [];
  const total = enCurso.length + alertas.length;

  return (
    <Popover.Root>
      <Popover.Trigger
        aria-label={total === 0 ? "Notificaciones" : `Notificaciones: ${total} pendientes`}
        className="relative inline-flex size-11 items-center justify-center rounded-sm border border-borde bg-superficie hover:bg-elevada md:size-8"
      >
        <Bell size={16} aria-hidden={true} />
        {total > 0 ? (
          <span
            data-testid="total-notificaciones"
            aria-hidden={true}
            className="absolute top-0 right-0 min-w-4 rounded-full bg-problema px-1 text-center text-[10px] leading-4 font-semibold text-sobre-acento tabular-nums"
          >
            {total > 99 ? "99+" : total}
          </span>
        ) : null}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="end"
          sideOffset={6}
          aria-label="Centro de notificaciones"
          className="entrar-flotante z-50 flex max-h-[80dvh] w-[min(24rem,calc(100vw-2rem))] flex-col gap-3 overflow-y-auto overscroll-contain rounded-md border border-borde bg-elevada p-3 text-sm text-texto shadow-lg"
        >
          <section aria-label="En curso">
            <h2 className="mb-1 text-xs font-semibold text-secundario uppercase">
              En curso ({enCurso.length})
            </h2>
            {enCurso.length === 0 ? (
              <p className="text-xs text-secundario">No hay subidas en curso.</p>
            ) : (
              <ul className="flex flex-col gap-1.5">
                {enCurso.map((t) => (
                  <li key={t.id} className="flex flex-col gap-1">
                    <span className="flex items-center gap-1.5">
                      <Upload size={12} aria-hidden={true} className="text-aprobado" />
                      <span className="min-w-0 break-words">
                        {t.episodioId} · {NOMBRES_RED[t.red]}
                      </span>
                      <span className="ml-auto text-xs text-secundario tabular-nums">
                        {t.estado === "pendiente"
                          ? "En cola"
                          : porcentaje(t) === null
                            ? "…"
                            : `${porcentaje(t)} %`}
                      </span>
                    </span>
                    <progress
                      className="h-1.5 w-full accent-[var(--acento)]"
                      max={100}
                      value={porcentaje(t) ?? undefined}
                      aria-label={`Avance de ${t.episodioId} en ${NOMBRES_RED[t.red]}`}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-label="Alertas">
            <h2 className="mb-1 text-xs font-semibold text-secundario uppercase">
              Alertas ({alertas.length})
            </h2>
            {alertas.length === 0 ? (
              <p className="text-xs text-secundario">Sin alertas.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {alertas.slice(0, MAXIMO_VISIBLE).map((a) => {
                  const destino = destinoDeAlerta(a);
                  const Icono = a.gravedad === "critica" ? CircleX : CircleAlert;
                  const contenido = (
                    <>
                      <Icono
                        size={14}
                        aria-hidden={true}
                        className={a.gravedad === "critica" ? "text-problema" : "text-atencion"}
                      />
                      <span className="min-w-0">
                        <span className="block font-medium">{a.titulo}</span>
                        <span className="block text-xs break-words text-secundario">
                          {a.detalle}
                        </span>
                      </span>
                    </>
                  );
                  return (
                    <li key={a.clave}>
                      {destino ? (
                        <Popover.Close asChild>
                          <Link
                            to={destino}
                            className="flex min-h-11 items-start gap-1.5 rounded-sm p-1 hover:bg-fondo md:min-h-0"
                          >
                            {contenido}
                          </Link>
                        </Popover.Close>
                      ) : (
                        <span className="flex items-start gap-1.5 p-1">{contenido}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
            {alertas.length > MAXIMO_VISIBLE ? (
              <Popover.Close asChild>
                <Link
                  to="/"
                  className="mt-1 inline-flex min-h-11 items-center text-xs text-acento underline md:min-h-6"
                >
                  Ver las {alertas.length} en el Panel
                </Link>
              </Popover.Close>
            ) : null}
          </section>
          <section aria-label="Recientes">
            <h2 className="mb-1 text-xs font-semibold text-secundario uppercase">Recientes</h2>
            {recientes.length === 0 ? (
              <p className="text-xs text-secundario">Todavía no se ha subido nada.</p>
            ) : (
              <ul className="flex flex-col gap-1">
                {recientes.map((t) => (
                  <li key={t.id} className="flex items-center gap-1.5 text-xs">
                    {t.estado === "exito" ? (
                      <CircleCheck size={14} aria-hidden={true} className="text-publicado" />
                    ) : (
                      <CircleX size={14} aria-hidden={true} className="text-problema" />
                    )}
                    <span className="min-w-0 break-words">
                      {t.episodioId} · {NOMBRES_RED[t.red]}
                    </span>
                    <span className="ml-auto text-secundario">
                      {t.estado === "exito"
                        ? "Terminó"
                        : t.estado === "fallido"
                          ? "Falló"
                          : "Por revisar"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
