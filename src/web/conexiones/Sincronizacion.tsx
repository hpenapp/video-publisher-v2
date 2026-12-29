import { useQueryClient } from "@tanstack/react-query";
import { CircleAlert, RefreshCw } from "lucide-react";
import { useRef, useState } from "react";
import { NOMBRES_RED } from "../../compartido/redes.ts";
import { api, ErrorApi, mensajeDeError } from "../api/cliente.ts";
import { claves, useImportacion } from "../api/consultas.ts";
import type { CambioImportacion } from "../api/tipos.ts";
import { AvisoDesactualizado, AvisoEnLinea, useAvisos } from "../ui/Avisos.tsx";
import { Boton } from "../ui/Boton.tsx";
import { Dialogo } from "../ui/Dialogo.tsx";
import { Esqueleto } from "../ui/Esqueleto.tsx";

const donde = (cambio: CambioImportacion) =>
  `${cambio.episodioId}${cambio.red ? ` · ${NOMBRES_RED[cambio.red]}` : " · contenido"}`;

/** «Sincronizar desde v1»: vista previa del plan y confirmación. */
export function Sincronizacion() {
  const cliente = useQueryClient();
  const { avisar } = useAvisos();
  const plan = useImportacion();
  const [confirmando, fijarConfirmando] = useState(false);
  const [aplicando, fijarAplicando] = useState(false);
  const [error, fijarError] = useState<string | null>(null);
  const enCurso = useRef(false);

  async function aplicar() {
    if (!plan.data || enCurso.current) return;
    enCurso.current = true;
    fijarAplicando(true);
    fijarError(null);
    try {
      const resultado = await api.importar(plan.data.digest);
      await Promise.all([
        cliente.invalidateQueries({ queryKey: claves.importacion }),
        cliente.invalidateQueries({ queryKey: claves.episodios }),
        cliente.invalidateQueries({ queryKey: ["episodio"] }),
        cliente.invalidateQueries({ queryKey: claves.resumen }),
        cliente.invalidateQueries({ queryKey: ["bitacora"] }),
      ]);
      fijarConfirmando(false);
      avisar(
        resultado.aplicado ? "exito" : "info",
        resultado.aplicado ? "Sincronizado desde v1." : "No había nada que aplicar.",
      );
    } catch (causa) {
      if (causa instanceof ErrorApi && causa.codigo === "plan_obsoleto") {
        // v1 cambió mientras se miraba la vista previa: se muestra la nueva.
        await plan.refetch();
        fijarError(
          "Los datos cambiaron mientras revisabas. Revisa la vista previa nueva y confirma de nuevo.",
        );
      } else {
        fijarError(mensajeDeError(causa));
      }
    } finally {
      enCurso.current = false;
      fijarAplicando(false);
    }
  }

  const datos = plan.data;
  const hayQueAplicar =
    datos !== undefined &&
    datos.nuevos.length + datos.actualizados.length + datos.eventosNuevos > 0;

  return (
    <section
      aria-labelledby="titulo-sincronizacion"
      className="flex flex-col gap-3 rounded-md border border-borde bg-superficie p-3"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="titulo-sincronizacion" className="mr-auto text-sm font-semibold">
          Sincronizar desde v1
        </h2>
        <Boton
          onClick={() => void plan.refetch()}
          cargando={plan.isFetching}
          icono={<RefreshCw size={14} aria-hidden={true} />}
        >
          Volver a revisar
        </Boton>
      </div>
      <p className="text-xs text-secundario">
        Trae los cambios que hizo la app anterior. No borra nada y, si v1 y esta app cambiaron lo
        mismo, se conserva lo de esta app y se avisa.
      </p>

      {plan.isPending ? (
        <Esqueleto className="h-16 w-full" etiqueta="Revisando v1…" />
      ) : plan.isError && !datos ? (
        <AvisoEnLinea tipo="error">{mensajeDeError(plan.error)}</AvisoEnLinea>
      ) : datos ? (
        <>
          {plan.isError ? (
            // Aplicar sigue siendo seguro: el servidor rechaza una vista previa que ya cambió.
            <AvisoDesactualizado error={plan.error} onReintentar={() => void plan.refetch()} />
          ) : null}
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-5">
            {[
              ["Nuevos", datos.nuevos.length],
              ["Actualizados", datos.actualizados.length],
              ["Sin cambios", datos.sinCambios.length],
              ["Conflictos", datos.conflictos.length],
              ["Eventos nuevos", datos.eventosNuevos],
            ].map(([nombre, valor]) => (
              <div key={nombre} className="rounded-sm border border-borde px-2 py-1">
                <dt className="text-xs text-secundario">{nombre}</dt>
                <dd className="font-semibold tabular-nums">{valor}</dd>
              </div>
            ))}
          </dl>
          {datos.nuevos.length > 0 ? (
            <p className="text-xs break-words">
              <span className="font-medium">Se crearán:</span> {datos.nuevos.join(", ")}
            </p>
          ) : null}
          {datos.actualizados.length > 0 ? (
            <p className="text-xs break-words">
              <span className="font-medium">Se actualizarán:</span>{" "}
              {datos.actualizados.map(donde).join("; ")}
            </p>
          ) : null}
          {datos.conflictos.length > 0 ? (
            <div className="flex flex-col gap-1">
              <h3 className="flex items-center gap-1 text-xs font-semibold text-atencion">
                <CircleAlert size={14} aria-hidden={true} />
                Conflictos: se conserva lo de esta app
              </h3>
              <ul className="flex flex-col gap-0.5 text-xs">
                {datos.conflictos.map((c) => (
                  <li key={`${c.episodioId}-${c.red ?? ""}-${c.motivo}`} className="break-words">
                    <span className="font-medium">{donde(c)}</span>
                    <span className="text-secundario"> — {c.motivo}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
          {datos.avisos.length > 0 ? (
            <ul className="flex flex-col gap-0.5 text-xs text-secundario">
              {datos.avisos.map((aviso) => (
                <li key={aviso}>{aviso}</li>
              ))}
            </ul>
          ) : null}
          {!hayQueAplicar ? (
            <p className="text-sm text-secundario">
              Todo está al día: no hay nada que sincronizar.
            </p>
          ) : null}
          <div>
            <Boton
              variante="primario"
              disabled={!hayQueAplicar}
              onClick={() => {
                fijarError(null);
                fijarConfirmando(true);
              }}
            >
              Sincronizar
            </Boton>
          </div>
        </>
      ) : null}

      <Dialogo
        abierto={confirmando}
        onCambiar={(valor) => !valor && fijarConfirmando(false)}
        titulo="Sincronizar desde v1"
        descripcion="Antes de aplicar se guarda un respaldo de la base de esta app."
        confirmar={{
          etiqueta: "Sincronizar ahora",
          onClick: () => void aplicar(),
          cargando: aplicando,
        }}
      >
        {datos ? (
          <p className="text-sm">
            Episodios nuevos: {datos.nuevos.length}. Actualizaciones: {datos.actualizados.length}.
            Eventos de la bitácora: {datos.eventosNuevos}.
            {datos.conflictos.length > 0
              ? ` Conflictos: ${datos.conflictos.length}; en ellos se conserva lo de esta app.`
              : ""}
          </p>
        ) : null}
        {error ? <AvisoEnLinea tipo="error">{error}</AvisoEnLinea> : null}
      </Dialogo>
    </section>
  );
}
