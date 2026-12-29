import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { useId, useState } from "react";
import { api, mensajeDeError } from "../api/cliente.ts";
import { claves, useConexiones, useConfig } from "../api/consultas.ts";
import { Descubrimiento } from "../conexiones/Descubrimiento.tsx";
import { Sincronizacion } from "../conexiones/Sincronizacion.tsx";
import { TarjetaRed } from "../conexiones/TarjetaRed.tsx";
import { TarjetaZernio } from "../conexiones/TarjetaZernio.tsx";
import { AvisoDesactualizado, AvisoEnLinea } from "../ui/Avisos.tsx";
import { Boton } from "../ui/Boton.tsx";
import { Esqueleto } from "../ui/Esqueleto.tsx";

const MODOS = {
  desactivada: "Desactivada: no se sube nada a las redes.",
  simulador: "Simulador: las subidas son de mentira y no llegan a ninguna red.",
  real: "Real: las subidas llegan a las redes.",
} as const;

const COMANDOS = [
  ["npm run corte", "Informe de requisitos; no escribe nada."],
  ["npm run corte -- --confirmar CORTE-DEFINITIVO", "Hace el corte: esta app queda como la única."],
  ["npm run corte -- --revertir", "Vuelve al modo de convivencia con v1."],
  [
    "npm run exportar -- --salida <carpeta>",
    "Escribe un cola.json en formato v1 para volver atrás a mano.",
  ],
] as const;

/** Estado de las redes, modo de publicación, sincronización con v1, descubrimiento y corte. */
export function PaginaConexiones() {
  const cliente = useQueryClient();
  const config = useConfig();
  const conexiones = useConexiones();
  const comprobar = useMutation({
    mutationFn: api.comprobarConexiones,
    onSuccess: (datos) => cliente.setQueryData(claves.conexiones, datos),
  });
  const real = config.data?.modoPublicacion === "real";

  return (
    <div className="flex flex-col gap-4 p-4">
      <h1 className="text-base font-semibold">Conexiones</h1>

      <section
        aria-labelledby="titulo-modo"
        className="flex flex-col gap-1 rounded-md border border-borde bg-superficie p-3"
      >
        <h2 id="titulo-modo" className="text-sm font-semibold">
          Modo de publicación
        </h2>
        {config.data ? (
          <>
            <p className="text-sm">{MODOS[config.data.modoPublicacion]}</p>
            <p className="text-xs text-secundario">
              {config.data.modo === "convivencia"
                ? "Convivencia con v1: publica solo desde una app; v1 no ve lo que sube esta."
                : "Independiente: esta app es la única que publica."}
            </p>
          </>
        ) : (
          <Esqueleto className="h-8 w-2/3" etiqueta="Cargando el modo…" />
        )}
      </section>

      <section aria-labelledby="titulo-redes" className="flex flex-col gap-2">
        <h2 id="titulo-redes" className="text-sm font-semibold">
          Redes
        </h2>
        {conexiones.isPending ? (
          <div
            className="grid gap-2 md:grid-cols-2"
            role="status"
            aria-label="Cargando las conexiones"
          >
            {[0, 1, 2, 3].map((i) => (
              <Esqueleto key={i} className="h-40 w-full" />
            ))}
          </div>
        ) : conexiones.isError && !conexiones.data ? (
          <div className="flex flex-col gap-2">
            <AvisoEnLinea tipo="error">{mensajeDeError(conexiones.error)}</AvisoEnLinea>
            <div>
              <Boton onClick={() => void conexiones.refetch()}>Reintentar</Boton>
            </div>
          </div>
        ) : (
          <>
            {conexiones.isError ? (
              <AvisoDesactualizado
                error={conexiones.error}
                onReintentar={() => void conexiones.refetch()}
              />
            ) : null}
            {config.data && !real ? (
              <p className="text-xs text-secundario">
                Las redes solo se comprueban contra la plataforma en modo real.
              </p>
            ) : null}
            {comprobar.isError ? (
              <AvisoEnLinea tipo="error">{mensajeDeError(comprobar.error)}</AvisoEnLinea>
            ) : null}
            <TarjetaZernio zernio={conexiones.data.zernio} puedeComprobar={real} />
            <div className="grid gap-2 md:grid-cols-2">
              {conexiones.data.redes.map((conexion) => (
                <TarjetaRed
                  key={conexion.red}
                  conexion={conexion}
                  simulador={config.data?.modoPublicacion === "simulador"}
                  puedeComprobar={real}
                  comprobando={comprobar.isPending}
                  onComprobar={() => comprobar.mutate()}
                />
              ))}
            </div>
          </>
        )}
      </section>

      <Sincronizacion />
      <Descubrimiento />

      <CorteDefinitivo />
    </div>
  );
}

/**
 * Plegable con el botón dentro del encabezado: un `h2` dentro de `summary` deja de contar como
 * encabezado para el lector de pantalla.
 */
function CorteDefinitivo() {
  const [abierto, fijarAbierto] = useState(false);
  const idPanel = useId();
  return (
    <section className="rounded-md border border-borde bg-superficie p-3">
      <h2 className="text-sm font-semibold">
        <button
          type="button"
          aria-expanded={abierto}
          aria-controls={idPanel}
          onClick={() => fijarAbierto(!abierto)}
          className="flex min-h-11 w-full cursor-pointer items-center gap-1 text-left md:min-h-0"
        >
          <ChevronRight
            size={14}
            aria-hidden={true}
            className={`transition-transform duration-100 ${abierto ? "rotate-90" : ""}`}
          />
          Corte definitivo
        </button>
      </h2>
      <div id={idPanel} hidden={!abierto} className="mt-2">
        <div className="flex flex-col gap-2">
          <p className="text-xs text-secundario">
            El corte se hace desde la terminal, en la carpeta del proyecto, y nunca toca la carpeta
            de v1.
          </p>
          <ul className="flex flex-col gap-1.5">
            {COMANDOS.map(([comando, explicacion]) => (
              <li key={comando} className="flex flex-col gap-0.5">
                <code className="rounded-sm bg-fondo px-2 py-1 text-xs break-all">{comando}</code>
                <span className="text-xs text-secundario">{explicacion}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
