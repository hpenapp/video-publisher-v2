import { useMutation, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";
import { api, mensajeDeError } from "../api/cliente.ts";
import { claves, useEmbudo } from "../api/consultas.ts";
import type { Embudo as DatosEmbudo, ResultadoEscaneo } from "../api/tipos.ts";
import { AvisoEnLinea } from "../ui/Avisos.tsx";
import { Boton } from "../ui/Boton.tsx";
import { useEsMovil } from "../ui/useMovil.ts";

const ETAPAS = [
  { campo: "porRevisar", etiqueta: "Por revisar", color: "--atencion" },
  { campo: "importado", etiqueta: "Importado", color: "--borrador" },
  { campo: "aprobado", etiqueta: "Aprobado", color: "--aprobado" },
  { campo: "programado", etiqueta: "Programado", color: "--programado" },
  { campo: "publicado", etiqueta: "Publicado", color: "--publicado" },
  { campo: "medido", etiqueta: "Medido", color: "--acento" },
] as const;

/** Frase corta del último escaneo. */
export function fraseDeEscaneo(e: ResultadoEscaneo): string {
  if (e.estado === "independiente") return "Modo independiente: no se lee content-creator.";
  if (e.estado === "sin_origen" || e.estado === "error") {
    return e.mensaje ?? "No se pudo leer content-creator.";
  }
  const partes: string[] = [];
  if (e.pendientes.length > 0) {
    partes.push(`${e.pendientes.length} video(s) nuevo(s) sin importar`);
  }
  if (e.nuevos.length > 0) partes.push(`${e.nuevos.length} episodio(s) nuevo(s)`);
  if (e.actualizados.length > 0) partes.push(`${e.actualizados.length} cambio(s) traído(s)`);
  if (e.conflictos.length > 0) partes.push(`${e.conflictos.length} conflicto(s) por revisar`);
  if (e.videosSinEpisodio.length > 0) {
    partes.push(`${e.videosSinEpisodio.length} video(s) sin episodio`);
  }
  return partes.length > 0 ? partes.join(" · ") : "Sin novedades en content-creator.";
}

function Barras({ embudo }: { embudo: DatosEmbudo }) {
  const total = Math.max(embudo.total.importado, embudo.porRevisar, 1);
  return (
    <ol aria-label="Etapas del embudo" className="flex flex-col gap-1.5">
      {ETAPAS.map(({ campo, etiqueta, color }) => {
        const cantidad = campo === "porRevisar" ? embudo.porRevisar : embudo.total[campo];
        return (
          <li key={campo} className="grid grid-cols-[6.5rem_1fr_3rem] items-center gap-2 text-sm">
            <span className="text-secundario">{etiqueta}</span>
            <span aria-hidden={true} className="h-2 overflow-hidden rounded-full bg-elevada">
              <span
                className="block h-full rounded-full"
                style={{ width: `${(cantidad / total) * 100}%`, background: `var(${color})` }}
              />
            </span>
            <span className="text-right font-medium tabular-nums">{cantidad}</span>
          </li>
        );
      })}
    </ol>
  );
}

/** Embudo por estado y «Buscar ahora». */
export function Embudo() {
  const cliente = useQueryClient();
  const consulta = useEmbudo();
  const invalidar = () =>
    Promise.all([
      cliente.invalidateQueries({ queryKey: claves.embudo }),
      cliente.invalidateQueries({ queryKey: claves.episodios }),
      cliente.invalidateQueries({ queryKey: claves.resumen }),
      cliente.invalidateQueries({ queryKey: claves.descubrimiento }),
    ]);
  const buscar = useMutation({ mutationFn: api.buscarNuevos, onSuccess: invalidar });
  // En móvil el detalle va plegado para no enterrar la matriz y sus filtros.
  const movil = useEsMovil();
  const [desplegado, setDesplegado] = useState(false);
  const mostrar = !movil || desplegado;

  const datos = consulta.data;
  // Es un complemento del panel: si falla, el panel sigue sin él.
  if (!datos) return null;
  const escaneo = buscar.data ?? datos.escaneo;

  return (
    <section
      aria-labelledby="titulo-embudo"
      className="order-last flex flex-col gap-2 md:order-none"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="titulo-embudo" className="text-sm font-semibold">
          Embudo de la fábrica
          <span className="ml-1 font-normal text-secundario">
            ({datos.embudo.episodios} episodios)
          </span>
        </h2>
        {movil ? (
          <Boton
            variante="fantasma"
            aria-expanded={desplegado}
            onClick={() => setDesplegado((valor) => !valor)}
          >
            {desplegado ? "Ocultar detalle" : "Ver detalle"}
          </Boton>
        ) : null}
        <Boton
          onClick={() => buscar.mutate()}
          cargando={buscar.isPending}
          icono={<RefreshCw size={16} aria-hidden={true} />}
        >
          Buscar ahora
        </Boton>
      </div>
      <div
        className={`${mostrar ? "flex" : "hidden"} flex-col gap-3 rounded-md border border-borde bg-superficie p-3`}
      >
        <Barras embudo={datos.embudo} />
        {escaneo ? (
          <p role="status" className="text-xs text-secundario" data-testid="escaneo">
            {fraseDeEscaneo(escaneo)}
            {escaneo.conflictos.length > 0 || escaneo.pendientes.length > 0 ? (
              <>
                {" "}
                <Link to="/conexiones" className="font-medium text-acento underline">
                  {escaneo.pendientes.length > 0 ? "Importar" : "Ver conflictos"}
                </Link>
              </>
            ) : null}
          </p>
        ) : null}
        {buscar.isError ? (
          <AvisoEnLinea tipo="error">{mensajeDeError(buscar.error)}</AvisoEnLinea>
        ) : null}
      </div>
    </section>
  );
}
