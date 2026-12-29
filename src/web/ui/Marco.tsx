import { useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ChartNoAxesColumn,
  ChevronDown,
  Clapperboard,
  Inbox,
  LayoutDashboard,
  MessageCircle,
  Plug,
  Upload,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router";
import {
  useConfig,
  useContadoresComentarios,
  useEntrantes,
  useSinConexion,
  useTrabajosAbiertos,
} from "../api/consultas.ts";
import type { Trabajo } from "../api/tipos.ts";
import { ProveedorAvisos } from "./Avisos.tsx";
import { Boton } from "./Boton.tsx";
import { CentroNotificaciones } from "./CentroNotificaciones.tsx";
import { SelectorTema } from "./Tema.tsx";
import { tituloDe } from "./titulo.ts";

const NAVEGACION = [
  { a: "/", etiqueta: "Panel", icono: LayoutDashboard },
  { a: "/revision", etiqueta: "Por revisar", icono: Inbox },
  { a: "/estudio", etiqueta: "Estudio", icono: Clapperboard },
  { a: "/analytics", etiqueta: "Analytics", icono: ChartNoAxesColumn },
  { a: "/comentarios", etiqueta: "Comentarios", icono: MessageCircle },
  { a: "/actividad", etiqueta: "Actividad", icono: Activity },
  { a: "/conexiones", etiqueta: "Conexiones", icono: Plug },
] as const;

/** Comentarios sin leer; no dice nada si no hay o si la consulta falla. */
function NoLeidos({ lateral }: { lateral: boolean }) {
  const { data } = useContadoresComentarios();
  const cantidad = data?.noLeidos ?? 0;
  if (cantidad <= 0) return null;
  return (
    <span
      role="status"
      aria-label={`${cantidad} comentarios sin leer`}
      className={`rounded-full bg-acento px-1.5 text-xs font-semibold text-sobre-acento tabular-nums ${lateral ? "ml-auto xl:ml-1" : ""}`}
    >
      {cantidad > 99 ? "99+" : cantidad}
    </span>
  );
}

function claseEnlace({ isActive }: { isActive: boolean }, lateral: boolean) {
  const base = lateral
    ? "flex min-h-8 items-center gap-2 rounded-sm px-2 py-1.5 text-sm font-medium xl:px-3 justify-center xl:justify-start"
    : "flex min-h-14 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 px-0.5 text-[11px] font-medium";
  return `${base} ${isActive ? "bg-fondo text-acento" : "text-secundario hover:text-texto"}`;
}

/** Cuántos episodios esperan revisión; sin ninguno, no se muestra nada. */
function ContadorRevision() {
  const { data } = useEntrantes();
  const cantidad = data?.porRevisar.length ?? 0;
  if (cantidad === 0) return null;
  return (
    <>
      <span
        aria-hidden={true}
        className="rounded-full bg-acento px-1.5 text-[11px] leading-5 font-semibold text-sobre-acento tabular-nums"
      >
        {cantidad}
      </span>
      <span className="sr-only">
        {cantidad === 1 ? "1 episodio por revisar" : `${cantidad} episodios por revisar`}
      </span>
    </>
  );
}

/** Avance total de las subidas abiertas, de 0 a 100; `null` si aún no hay bytes conocidos. */
export function porcentajeDe(trabajos: readonly Trabajo[]): number | null {
  const total = trabajos.reduce((suma, t) => suma + t.bytesTotal, 0);
  if (total <= 0) return null;
  const enviados = trabajos.reduce((suma, t) => suma + Math.min(t.bytesEnviados, t.bytesTotal), 0);
  return Math.round((enviados / total) * 100);
}

/** Subidas en curso, visibles desde cualquier ruta y tras recargar (vienen de la base). */
function EstadoSubidas() {
  const { data } = useTrabajosAbiertos();
  const trabajos = data?.trabajos ?? [];
  if (trabajos.length === 0) return null;
  const porcentaje = porcentajeDe(trabajos);
  const enCola = trabajos.filter((t) => t.estado === "pendiente").length;
  return (
    <div
      role="status"
      aria-label="Subidas en curso"
      className="flex min-w-0 items-center gap-2 rounded-sm border border-borde bg-superficie px-2 py-1 text-xs"
    >
      <Upload size={14} aria-hidden={true} className="shrink-0 text-aprobado" />
      {/* En móvil solo icono y porcentaje, para que la cabecera no crezca; el resto, al lector. */}
      <span className="truncate font-medium max-md:sr-only">
        {trabajos.length === 1 ? "Subiendo 1 trabajo" : `Subiendo ${trabajos.length} trabajos`}
        {enCola > 0 ? ` (${enCola} en cola)` : ""}
      </span>
      <progress
        className="h-1.5 w-16 shrink-0 accent-[var(--acento)] max-md:sr-only"
        max={100}
        value={porcentaje ?? undefined}
        aria-label="Avance de las subidas"
      />
      <span className="tabular-nums">{porcentaje === null ? "…" : `${porcentaje} %`}</span>
    </div>
  );
}

/** Con datos ya en pantalla, un servidor caído no se nota: se dice en todas las secciones. */
function SinConexion() {
  const cliente = useQueryClient();
  if (!useSinConexion()) return null;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-borde bg-superficie px-4 py-2 text-sm text-problema"
    >
      <span className="min-w-0 flex-1">
        Sin conexión con el servidor: lo que ves puede estar desactualizado. Revisa que siga
        abierto.
      </span>
      <Boton onClick={() => void cliente.refetchQueries()}>Reintentar</Boton>
    </div>
  );
}

const CLAVE_BANDA = "vp:alto-banda";

/** Alto de la banda en la visita anterior: se reserva hasta saber el modo (no guarda su texto). */
function altoRecordado(): number {
  try {
    return Number(localStorage.getItem(CLAVE_BANDA)) || 0;
  } catch {
    return 0;
  }
}

function Bandas() {
  const { data } = useConfig();
  const [abierta, fijarAbierta] = useState(false);
  const banda = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!data || abierta) return;
    try {
      localStorage.setItem(CLAVE_BANDA, String(banda.current?.offsetHeight ?? 0));
    } catch {
      // Sin almacenamiento local: la banda solo empuja la página al llegar.
    }
  }, [data, abierta]);
  if (!data) {
    const alto = altoRecordado();
    return alto > 0 ? (
      <div
        aria-hidden={true}
        data-testid="hueco-banda"
        className="border-b border-borde bg-superficie"
        style={{ height: alto }}
      />
    ) : null;
  }
  const mensajes: string[] = [];
  if (data.modoPublicacion === "desactivada") {
    mensajes.push("Publicación desactivada: no se sube nada a las redes.");
  } else if (data.modoPublicacion === "simulador") {
    mensajes.push("Modo simulador: las subidas son de mentira y no llegan a ninguna red.");
  }
  if (data.modo === "convivencia") {
    mensajes.push("Convivencia con v1: publica solo desde una app; v1 no ve lo que sube esta.");
  }
  if (mensajes.length === 0) return null;
  const resumen = [
    data.modoPublicacion === "simulador" ? "Modo simulador" : null,
    data.modoPublicacion === "desactivada" ? "Publicación desactivada" : null,
    data.modoPublicacion === "real" ? "Publicación real" : null,
    data.modo === "convivencia" ? "con v1" : null,
  ].filter((parte) => parte !== null);
  return (
    <div
      ref={banda}
      role="note"
      className="border-b border-borde bg-superficie px-4 text-xs text-atencion md:py-1.5"
    >
      {/* En móvil, una línea que se despliega; el texto completo sigue para lectores de pantalla. */}
      <button
        type="button"
        aria-expanded={abierta}
        onClick={() => fijarAbierta(!abierta)}
        className="flex min-h-11 w-full items-center justify-between gap-2 text-left font-medium md:hidden"
      >
        {resumen.join(" · ")}
        <ChevronDown
          size={14}
          aria-hidden={true}
          className={`transition-transform duration-100 ease-out ${abierta ? "rotate-180" : ""}`}
        />
      </button>
      <div className={abierta ? "pb-1.5" : "sr-only md:not-sr-only"}>
        {mensajes.map((mensaje) => (
          <p key={mensaje}>{mensaje}</p>
        ))}
      </div>
    </div>
  );
}

/**
 * Título de la pestaña por pantalla y, al cambiar de sección, foco en el contenido. Moverse entre
 * episodios o filtros no mueve el foco: se perdería el botón que se estaba usando.
 */
function useCambioDePantalla() {
  const { pathname } = useLocation();
  const contenido = useRef<HTMLElement>(null);
  const seccion = pathname.split("/")[1] ?? "";
  const anterior = useRef(seccion);
  useEffect(() => {
    document.title = tituloDe(pathname);
  }, [pathname]);
  useEffect(() => {
    if (anterior.current === seccion) return;
    anterior.current = seccion;
    contenido.current?.focus({ preventScroll: true });
  }, [seccion]);
  return contenido;
}

export function Marco() {
  const contenido = useCambioDePantalla();
  return (
    <ProveedorAvisos>
      <div className="flex min-h-dvh">
        <a
          href="#contenido"
          className="sr-only rounded-sm bg-acento text-sm font-medium text-sobre-acento focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2"
        >
          Saltar al contenido
        </a>
        <aside className="sticky top-0 hidden h-dvh w-16 shrink-0 flex-col gap-4 border-r border-borde bg-superficie p-2 md:flex xl:w-[220px] xl:p-3">
          <div className="flex items-center justify-center gap-2 px-1 py-2 xl:justify-start">
            <img src="/icono.svg" alt="" width={24} height={24} />
            <span className="hidden text-sm font-semibold xl:inline">Centro de publicación</span>
          </div>
          <nav aria-label="Principal" className="flex flex-col gap-1">
            {NAVEGACION.map(({ a, etiqueta, icono: Icono }) => (
              <NavLink
                key={a}
                to={a}
                end={a === "/"}
                title={etiqueta}
                className={(estado) => claseEnlace(estado, true)}
              >
                <Icono size={18} aria-hidden={true} />
                <span className="sr-only xl:not-sr-only">{etiqueta}</span>
                {a === "/revision" ? <ContadorRevision /> : null}
                {a === "/comentarios" ? <NoLeidos lateral={true} /> : null}
              </NavLink>
            ))}
          </nav>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:pb-0">
          <Bandas />
          <SinConexion />
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-borde bg-superficie px-3 py-2 md:px-4">
            <span className="flex items-center gap-2 text-sm font-semibold md:hidden">
              <img src="/icono.svg" alt="" width={20} height={20} />
              Centro de publicación
            </span>
            <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-1 md:gap-2">
              <EstadoSubidas />
              <CentroNotificaciones />
              <SelectorTema />
            </div>
          </header>
          <main
            ref={contenido}
            id="contenido"
            tabIndex={-1}
            className="flex min-w-0 flex-1 flex-col outline-none"
          >
            <Outlet />
          </main>
        </div>

        <nav
          aria-label="Principal"
          className="fixed inset-x-0 bottom-0 z-30 flex border-t border-borde bg-superficie pb-[env(safe-area-inset-bottom)] md:hidden"
        >
          {NAVEGACION.map(({ a, etiqueta, icono: Icono }) => (
            <NavLink
              key={a}
              to={a}
              end={a === "/"}
              className={(estado) => claseEnlace(estado, false)}
            >
              <Icono size={20} aria-hidden={true} />
              <span className="flex max-w-full items-center gap-1">
                <span className="truncate">{etiqueta}</span>
                {a === "/revision" ? <ContadorRevision /> : null}
                {a === "/comentarios" ? <NoLeidos lateral={false} /> : null}
              </span>
            </NavLink>
          ))}
        </nav>
      </div>
    </ProveedorAvisos>
  );
}
