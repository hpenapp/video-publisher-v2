import { useQueryClient } from "@tanstack/react-query";
import { CalendarClock, FilePlus2, Inbox, X } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { diaCdmx } from "../../compartido/fechas.ts";
import { api, mensajeDeError } from "../api/cliente.ts";
import { claves, useDescubrimiento, useEpisodios, useResumen } from "../api/consultas.ts";
import { DialogoNuevoEpisodio } from "../estudio/DialogoNuevoEpisodio.tsx";
import { AvisoDesactualizado, AvisoEnLinea, useAvisos } from "../ui/Avisos.tsx";
import { Boton } from "../ui/Boton.tsx";
import { Esqueleto } from "../ui/Esqueleto.tsx";
import { useEsMovil } from "../ui/useMovil.ts";
import { Vacio } from "../ui/Vacio.tsx";
import { Alertas } from "./Alertas.tsx";
import { Calendario } from "./Calendario.tsx";
import { esMes, type Mes, mesActual, sumarMeses } from "./calendario.ts";
import { DialogoReprogramar } from "./DialogoReprogramar.tsx";
import { Embudo } from "./Embudo.tsx";
import { BarraFiltros } from "./Filtros.tsx";
import {
  aParams,
  type Filtros,
  filasDeMatriz,
  filtrarEpisodios,
  fraseDeSituacion,
  hayFiltros,
  leerFiltros,
  ordenCronologico,
  redesVisibles,
} from "./filtros.ts";
import { Kpis } from "./Kpis.tsx";
import { Matriz } from "./Matriz.tsx";

function Cargando() {
  return (
    <div className="flex flex-col gap-3" role="status" aria-label="Cargando el panel">
      <Esqueleto className="h-6 w-2/3" />
      <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Esqueleto key={i} className="h-32 w-full" />
        ))}
      </div>
      <Esqueleto className="h-48 w-full" />
    </div>
  );
}

export function PaginaPanel() {
  const cliente = useQueryClient();
  const { avisar } = useAvisos();
  const [params, fijarParams] = useSearchParams();
  const filtros = useMemo(() => leerFiltros(params), [params]);
  const episodios = useEpisodios();
  const resumen = useResumen();
  const descubrimiento = useDescubrimiento(true);

  const [seleccion, fijarSeleccion] = useState<ReadonlySet<string> | null>(null);
  const [reprogramando, fijarReprogramando] = useState(false);
  const [creando, fijarCreando] = useState(false);
  const [descartando, fijarDescartando] = useState<string | null>(null);
  const movil = useEsMovil();
  const [alertasAbiertas, setAlertasAbiertas] = useState(false);

  function cambiar(cambios: Partial<Filtros>) {
    // Escribir en el buscador no llena el historial de pasos.
    const soloTexto = Object.keys(cambios).every((c) => c === "q");
    fijarParams(aParams({ ...filtros, ...cambios }), { replace: soloTexto });
  }

  async function descartar(clave: string) {
    fijarDescartando(clave);
    try {
      await api.descartarAlerta(clave);
      await cliente.invalidateQueries({ queryKey: claves.resumen });
    } catch (causa) {
      avisar("error", mensajeDeError(causa));
    } finally {
      fijarDescartando(null);
    }
  }

  const todos = episodios.data?.episodios;
  const visibles = useMemo(
    () => (todos ? ordenCronologico(filtrarEpisodios(todos, filtros)) : []),
    [todos, filtros],
  );
  const limpiarFiltros = () => fijarParams(aParams({ ...filtros, red: null, estado: null, q: "" }));
  const redes = redesVisibles(filtros);
  const ahora = new Date();
  const hoy = diaCdmx(ahora);
  const mes: Mes = filtros.mes ?? mesActual(ahora);
  const nuevos = descubrimiento.data?.videosNuevos ?? [];

  if (episodios.isPending || resumen.isPending) {
    return (
      <div className="p-4">
        <h1 className="mb-3 text-base font-semibold">Panel</h1>
        <Cargando />
      </div>
    );
  }
  // Solo sin datos: un refresco fallido no borra el panel ni cierra lo que esté abierto.
  if (!todos || !resumen.data) {
    const causa = episodios.error ?? resumen.error;
    return (
      <div className="flex flex-col gap-3 p-4">
        <h1 className="text-base font-semibold">Panel</h1>
        <AvisoEnLinea tipo="error">
          {causa ? mensajeDeError(causa) : "No se pudo cargar el panel."}
        </AvisoEnLinea>
        <div>
          <Boton
            onClick={() => {
              void episodios.refetch();
              void resumen.refetch();
            }}
          >
            Reintentar
          </Boton>
        </div>
      </div>
    );
  }
  if (todos.length === 0) {
    return (
      <div className="p-4">
        <h1 className="text-base font-semibold">Panel</h1>
        <Vacio
          icono={Inbox}
          titulo="Todavía no hay episodios"
          descripcion="Trae tu cola desde v1 o crea un episodio nuevo a partir de un video que ya exista."
          accion={
            <div className="flex flex-wrap justify-center gap-2">
              <Link
                to="/conexiones"
                className="inline-flex min-h-11 items-center rounded-sm bg-acento px-3 text-sm font-medium text-sobre-acento md:min-h-8"
              >
                Sincronizar desde v1
              </Link>
              {nuevos.length > 0 ? (
                <Boton
                  onClick={() => fijarCreando(true)}
                  icono={<FilePlus2 size={16} aria-hidden={true} />}
                >
                  Crear episodio
                </Boton>
              ) : null}
            </div>
          }
        />
        <DialogoNuevoEpisodio
          abierto={creando}
          onCerrar={() => fijarCreando(false)}
          videos={nuevos}
          portadas={descubrimiento.data?.portadas ?? []}
        />
      </div>
    );
  }

  const conHuecos = filtros.estado === null && filtros.q.trim() === "";
  const filas = filasDeMatriz(visibles, resumen.data.huecos, redes, conHuecos);
  const idsVisibles = visibles.map((e) => e.id);
  const elegidos = idsVisibles.filter((id) => seleccion?.has(id));

  return (
    <div className="flex flex-col gap-3 p-4 md:gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-base font-semibold">Panel</h1>
        <p className="text-sm text-secundario" data-testid="situacion">
          {fraseDeSituacion(resumen.data, todos)}
        </p>
      </div>

      {episodios.isError || resumen.isError ? (
        <AvisoDesactualizado
          error={episodios.error ?? resumen.error}
          onReintentar={() => {
            void episodios.refetch();
            void resumen.refetch();
          }}
        />
      ) : null}

      <Kpis resumen={resumen.data} red={filtros.red} onElegir={(red) => cambiar({ red })} />

      <Embudo />

      {/* En móvil, sin alertas no ocupa sitio y, con ellas, van plegadas para no enterrar los
          episodios; la campana y el contador siguen avisando. */}
      <section
        aria-labelledby="titulo-alertas"
        className={`flex-col gap-2 ${resumen.data.alertas.length > 0 ? "flex" : "hidden md:flex"}`}
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="titulo-alertas" className="text-sm font-semibold">
            Alertas{resumen.data.alertas.length > 0 ? ` (${resumen.data.alertas.length})` : ""}
          </h2>
          {movil && resumen.data.alertas.length > 0 ? (
            <Boton
              variante="fantasma"
              aria-expanded={alertasAbiertas}
              onClick={() => setAlertasAbiertas((valor) => !valor)}
            >
              {alertasAbiertas ? "Ocultar alertas" : "Ver alertas"}
            </Boton>
          ) : null}
        </div>
        {!movil || alertasAbiertas ? (
          <Alertas
            alertas={resumen.data.alertas}
            onDescartar={(c) => void descartar(c)}
            descartando={descartando}
          />
        ) : null}
      </section>

      <section aria-labelledby="titulo-episodios" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="titulo-episodios" className="text-sm font-semibold">
            Episodios
            <span className="ml-1 font-normal text-secundario">
              ({visibles.length}
              {hayFiltros(filtros) ? ` de ${todos.length}` : ""})
            </span>
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {nuevos.length > 0 ? (
              <Boton
                onClick={() => fijarCreando(true)}
                icono={<FilePlus2 size={16} aria-hidden={true} />}
              >
                Nuevo episodio
              </Boton>
            ) : null}
            {filtros.vista === "matriz" ? (
              seleccion === null ? (
                <Boton
                  onClick={() => fijarSeleccion(new Set())}
                  icono={<CalendarClock size={16} aria-hidden={true} />}
                >
                  Reprogramar…
                </Boton>
              ) : (
                <>
                  <Boton
                    onClick={() =>
                      fijarSeleccion(
                        elegidos.length === idsVisibles.length ? new Set() : new Set(idsVisibles),
                      )
                    }
                  >
                    {elegidos.length === idsVisibles.length
                      ? "Quitar todos"
                      : "Elegir todos los visibles"}
                  </Boton>
                  <Boton
                    variante="primario"
                    disabled={elegidos.length === 0}
                    onClick={() => fijarReprogramando(true)}
                    icono={<CalendarClock size={16} aria-hidden={true} />}
                  >
                    {`Reprogramar ${elegidos.length}`}
                  </Boton>
                  <Boton
                    variante="fantasma"
                    onClick={() => fijarSeleccion(null)}
                    icono={<X size={16} aria-hidden={true} />}
                  >
                    Cancelar
                  </Boton>
                </>
              )
            ) : null}
          </div>
        </div>
        <BarraFiltros filtros={filtros} onCambiar={cambiar} onLimpiar={limpiarFiltros} />
        {filtros.vista === "calendario" ? (
          <Calendario
            episodios={visibles}
            mes={mes}
            hoy={hoy}
            huecos={resumen.data.huecos}
            red={filtros.red}
            onMes={(accion) => {
              const destino =
                accion === "hoy" ? null : sumarMeses(mes, accion === "anterior" ? -1 : 1);
              // Fuera de los años admitidos el botón no hace nada (el calendario no lo soporta).
              if (destino === null || esMes(destino)) cambiar({ mes: destino });
            }}
          />
        ) : (
          <Matriz
            filas={filas}
            redes={redes}
            onLimpiar={hayFiltros(filtros) ? limpiarFiltros : undefined}
            seleccion={
              seleccion
                ? {
                    ids: seleccion,
                    alternar: (id) =>
                      fijarSeleccion((actual) => {
                        const nueva = new Set(actual);
                        if (nueva.has(id)) nueva.delete(id);
                        else nueva.add(id);
                        return nueva;
                      }),
                  }
                : null
            }
          />
        )}
      </section>

      <DialogoReprogramar
        abierto={reprogramando}
        ids={elegidos}
        onCerrar={() => fijarReprogramando(false)}
        onAplicado={() => {
          fijarReprogramando(false);
          fijarSeleccion(null);
        }}
      />
      <DialogoNuevoEpisodio
        abierto={creando}
        onCerrar={() => fijarCreando(false)}
        videos={nuevos}
        portadas={descubrimiento.data?.portadas ?? []}
      />
    </div>
  );
}
