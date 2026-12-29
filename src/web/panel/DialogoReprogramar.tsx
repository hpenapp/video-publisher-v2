import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import type { CuerpoReprogramarSimular } from "../../compartido/esquemas.ts";
import { formatearFechaHora } from "../../compartido/fechas.ts";
import { api, ErrorApi, mensajeDeError } from "../api/cliente.ts";
import { claves } from "../api/consultas.ts";
import type { PlanReprogramacion } from "../api/tipos.ts";
import { AvisoEnLinea, useAvisos } from "../ui/Avisos.tsx";
import { Boton } from "../ui/Boton.tsx";
import { Campo, Entrada } from "../ui/Campo.tsx";
import { Dialogo } from "../ui/Dialogo.tsx";

interface Props {
  /** En el orden en que se mostraban en la tabla: la «secuencia» los asigna en ese orden. */
  ids: readonly string[];
  abierto: boolean;
  onCerrar: () => void;
  onAplicado: () => void;
}

type Modo = "desplazar" | "secuencia";

/** Arma el cuerpo, o `null` mientras lo escrito no sea válido. */
export function cuerpoDeReprogramacion(
  modo: Modo,
  ids: readonly string[],
  campos: { dias: string; inicio: string; hora: string; cadaDias: string },
): CuerpoReprogramarSimular | null {
  if (ids.length === 0) return null;
  if (modo === "desplazar") {
    const dias = Number(campos.dias);
    return campos.dias.trim() !== "" && Number.isInteger(dias) && dias !== 0
      ? { ids: [...ids], modo, dias }
      : null;
  }
  const cadaDias = Number(campos.cadaDias);
  return /^\d{4}-\d\d-\d\d$/.test(campos.inicio) &&
    /^([01]\d|2[0-3]):[0-5]\d$/.test(campos.hora) &&
    Number.isInteger(cadaDias) &&
    cadaDias > 0
    ? { ids: [...ids], modo, inicio: campos.inicio, hora: campos.hora, cadaDias }
    : null;
}

function Contenido({ ids, onCerrar, onAplicado }: Omit<Props, "abierto">) {
  const cliente = useQueryClient();
  const { avisar } = useAvisos();
  const [modo, fijarModo] = useState<Modo>("desplazar");
  const [campos, fijarCampos] = useState({ dias: "7", inicio: "", hora: "15:00", cadaDias: "1" });
  const [vista, fijarVista] = useState<{
    plan: PlanReprogramacion;
    cuerpo: CuerpoReprogramarSimular;
  } | null>(null);
  const [error, fijarError] = useState<string | null>(null);
  const [calculando, fijarCalculando] = useState(false);
  const [aplicando, fijarAplicando] = useState(false);
  const enCurso = useRef(false);

  const cuerpo = cuerpoDeReprogramacion(modo, ids, campos);
  // La vista previa solo vale para exactamente lo escrito cuando se calculó.
  const vigente =
    vista !== null && cuerpo !== null && JSON.stringify(vista.cuerpo) === JSON.stringify(cuerpo);

  function cambiar(cambios: Partial<typeof campos>) {
    fijarCampos((actuales) => ({ ...actuales, ...cambios }));
    fijarVista(null);
    fijarError(null);
  }

  async function calcular(): Promise<boolean> {
    if (!cuerpo) return false;
    fijarCalculando(true);
    fijarError(null);
    try {
      fijarVista({ plan: await api.reprogramarSimular(cuerpo), cuerpo });
      return true;
    } catch (causa) {
      fijarVista(null);
      fijarError(mensajeDeError(causa));
      return false;
    } finally {
      fijarCalculando(false);
    }
  }

  async function aplicar() {
    if (!vista || !vigente || enCurso.current) return;
    enCurso.current = true;
    fijarAplicando(true);
    fijarError(null);
    try {
      const resultado = await api.reprogramar({ ...vista.cuerpo, plan: vista.plan.plan });
      await Promise.all([
        cliente.invalidateQueries({ queryKey: claves.episodios }),
        cliente.invalidateQueries({ queryKey: ["episodio"] }),
        cliente.invalidateQueries({ queryKey: claves.resumen }),
        cliente.invalidateQueries({ queryKey: ["bitacora"] }),
      ]);
      avisar(
        "exito",
        resultado.cambios.length === 1
          ? "Se reprogramó 1 episodio."
          : `Se reprogramaron ${resultado.cambios.length} episodios.`,
      );
      onAplicado();
    } catch (causa) {
      if (causa instanceof ErrorApi && causa.codigo === "plan_obsoleto") {
        // Los datos cambiaron mientras se miraba la vista previa: se recalcula y se vuelve a pedir confirmar.
        fijarVista(null);
        if (await calcular()) {
          fijarError(
            "Los datos cambiaron mientras revisabas. Revisa la vista previa nueva y confirma de nuevo.",
          );
        }
      } else {
        fijarError(mensajeDeError(causa));
      }
    } finally {
      enCurso.current = false;
      fijarAplicando(false);
    }
  }

  const invalidan = vista?.plan.cambios.filter((c) => c.invalida).length ?? 0;
  const aplicables = vista?.plan.cambios.length ?? 0;

  return (
    <Dialogo
      abierto
      onCambiar={(valor) => !valor && onCerrar()}
      titulo="Reprogramar episodios"
      descripcion={`Cambia la fecha de ${ids.length === 1 ? "1 episodio" : `${ids.length} episodios`}. Los que ya tienen algo en una plataforma se omiten.`}
      ancho="amplio"
      acciones={
        <Boton
          variante="secundario"
          onClick={() => void calcular()}
          cargando={calculando}
          disabled={cuerpo === null}
        >
          Ver vista previa
        </Boton>
      }
      confirmar={{
        // Sin vista previa todavía no se sabe a cuántos: no se promete «0».
        etiqueta: !vigente
          ? "Aplicar"
          : aplicables === 1
            ? "Aplicar a 1 episodio"
            : `Aplicar a ${aplicables} episodios`,
        onClick: () => void aplicar(),
        deshabilitado: !vigente || aplicables === 0,
        cargando: aplicando,
      }}
    >
      <fieldset className="flex flex-col gap-2">
        <legend className="mb-1 text-xs font-medium text-secundario">Cómo reprogramar</legend>
        <label className="flex min-h-11 items-center gap-2 text-sm md:min-h-6">
          <input
            type="radio"
            name="modo-reprogramar"
            className="size-4 accent-[var(--acento)]"
            checked={modo === "desplazar"}
            onChange={() => {
              fijarModo("desplazar");
              fijarVista(null);
              fijarError(null);
            }}
          />
          Mover varios días (también las fechas propias de cada red)
        </label>
        <label className="flex min-h-11 items-center gap-2 text-sm md:min-h-6">
          <input
            type="radio"
            name="modo-reprogramar"
            className="size-4 accent-[var(--acento)]"
            checked={modo === "secuencia"}
            onChange={() => {
              fijarModo("secuencia");
              fijarVista(null);
              fijarError(null);
            }}
          />
          Una secuencia nueva, en el orden de la tabla
        </label>
      </fieldset>
      {modo === "desplazar" ? (
        <Campo
          id="reprogramar-dias"
          etiqueta="Días a mover"
          ayuda="Positivo para adelantar, negativo para atrasar."
        >
          <Entrada
            id="reprogramar-dias"
            type="number"
            inputMode="numeric"
            step={1}
            value={campos.dias}
            onChange={(e) => cambiar({ dias: e.target.value })}
          />
        </Campo>
      ) : (
        <div className="grid gap-2 sm:grid-cols-3">
          <Campo id="reprogramar-inicio" etiqueta="Primer día">
            <Entrada
              id="reprogramar-inicio"
              type="date"
              value={campos.inicio}
              onChange={(e) => cambiar({ inicio: e.target.value })}
            />
          </Campo>
          <Campo id="reprogramar-hora" etiqueta="Hora (CDMX)">
            <Entrada
              id="reprogramar-hora"
              type="time"
              value={campos.hora}
              onChange={(e) => cambiar({ hora: e.target.value })}
            />
          </Campo>
          <Campo id="reprogramar-cada" etiqueta="Cada cuántos días">
            <Entrada
              id="reprogramar-cada"
              type="number"
              inputMode="numeric"
              min={1}
              step={1}
              value={campos.cadaDias}
              onChange={(e) => cambiar({ cadaDias: e.target.value })}
            />
          </Campo>
        </div>
      )}
      {error ? <AvisoEnLinea tipo="error">{error}</AvisoEnLinea> : null}
      {vista ? (
        <div className="flex flex-col gap-2" aria-live="polite">
          {vista.plan.cambios.length > 0 ? (
            <>
              <table className="w-full text-sm">
                <caption className="sr-only">Vista previa de las fechas nuevas</caption>
                <thead>
                  <tr className="text-left text-xs text-secundario">
                    <th scope="col" className="py-1 pr-2 font-medium">
                      Episodio
                    </th>
                    <th scope="col" className="py-1 pr-2 font-medium">
                      Antes
                    </th>
                    <th scope="col" className="py-1 font-medium">
                      Después
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {vista.plan.cambios.map((cambio) => (
                    <tr key={cambio.id} className="border-t border-borde align-top">
                      <th scope="row" className="py-1 pr-2 text-left font-medium">
                        <span className="whitespace-nowrap">{cambio.id}</span>
                        {cambio.invalida ? (
                          <span className="block text-xs font-normal text-atencion">
                            Pierde la aprobación
                          </span>
                        ) : null}
                      </th>
                      <td className="py-1 pr-2 text-secundario tabular-nums">
                        {formatearFechaHora(cambio.antes)}
                      </td>
                      <td className="py-1 tabular-nums">{formatearFechaHora(cambio.despues)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {invalidan > 0 ? (
                <AvisoEnLinea tipo="info">
                  {invalidan === 1
                    ? "1 aprobación quedará sin efecto: habrá que aprobar de nuevo ese episodio."
                    : `${invalidan} aprobaciones quedarán sin efecto: habrá que aprobar de nuevo esos episodios.`}
                </AvisoEnLinea>
              ) : null}
            </>
          ) : (
            <AvisoEnLinea tipo="info">Ningún episodio cambiaría de fecha.</AvisoEnLinea>
          )}
          {vista.plan.omitidos.length > 0 ? (
            <div>
              <h3 className="mb-1 text-xs font-semibold text-secundario">
                Omitidos ({vista.plan.omitidos.length})
              </h3>
              <ul className="flex flex-col gap-1 text-sm">
                {vista.plan.omitidos.map((omitido) => (
                  <li key={omitido.id}>
                    <span className="font-medium break-words">{omitido.id}</span>
                    <span className="text-secundario"> — {omitido.motivo}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : (
        <p className="text-xs text-secundario">
          Pulsa «Ver vista previa» para ver las fechas nuevas antes de aplicarlas.
        </p>
      )}
    </Dialogo>
  );
}

export function DialogoReprogramar({ abierto, ...resto }: Props) {
  return abierto ? <Contenido {...resto} /> : null;
}
