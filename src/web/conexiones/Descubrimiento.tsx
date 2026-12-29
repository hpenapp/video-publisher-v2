import { useQueryClient } from "@tanstack/react-query";
import { FilePlus2, Film } from "lucide-react";
import { useRef, useState } from "react";
import { api, mensajeDeError } from "../api/cliente.ts";
import { claves, useDescubrimiento, useEpisodios } from "../api/consultas.ts";
import type { Descubrimiento as DatosDescubrimiento } from "../api/tipos.ts";
import { DialogoNuevoEpisodio } from "../estudio/DialogoNuevoEpisodio.tsx";
import { AvisoDesactualizado, AvisoEnLinea, useAvisos } from "../ui/Avisos.tsx";
import { Boton } from "../ui/Boton.tsx";
import { Dialogo } from "../ui/Dialogo.tsx";
import { Esqueleto } from "../ui/Esqueleto.tsx";

type VersionNueva = DatosDescubrimiento["versionesNuevas"][number];

const nombreDe = (ruta: string) => ruta.split("/").slice(-1)[0] ?? ruta;

/** Videos que existen en la carpeta de contenido y todavía no son episodios, y versiones nuevas de los que sí. */
export function Descubrimiento() {
  const cliente = useQueryClient();
  const { avisar } = useAvisos();
  const descubrimiento = useDescubrimiento(true);
  const episodios = useEpisodios();
  const [nuevo, fijarNuevo] = useState<string | null>(null);
  const [cambiando, fijarCambiando] = useState<VersionNueva | null>(null);
  const [enviando, fijarEnviando] = useState(false);
  const [error, fijarError] = useState<string | null>(null);
  const enCurso = useRef(false);

  const datos = descubrimiento.data;
  const episodioDe = (id: string) => episodios.data?.episodios.find((e) => e.id === id);

  async function usarVersion(version: VersionNueva) {
    const episodio = episodioDe(version.episodioId);
    if (!episodio || enCurso.current) return;
    enCurso.current = true;
    fijarEnviando(true);
    fijarError(null);
    try {
      const resultado = await api.editar(episodio.id, {
        version: episodio.version,
        video: version.ruta,
      });
      await Promise.all([
        cliente.invalidateQueries({ queryKey: claves.episodios }),
        cliente.invalidateQueries({ queryKey: ["episodio"] }),
        cliente.invalidateQueries({ queryKey: claves.descubrimiento }),
        cliente.invalidateQueries({ queryKey: claves.resumen }),
      ]);
      fijarCambiando(null);
      avisar(
        "exito",
        resultado.invalidada
          ? `${episodio.id} ahora usa v${version.version}. La aprobación quedó sin efecto: hay que aprobar de nuevo.`
          : `${episodio.id} ahora usa v${version.version}.`,
      );
    } catch (causa) {
      fijarError(mensajeDeError(causa));
    } finally {
      enCurso.current = false;
      fijarEnviando(false);
    }
  }

  const episodioCambiando = cambiando ? episodioDe(cambiando.episodioId) : undefined;

  return (
    <section
      aria-labelledby="titulo-descubrimiento"
      className="flex flex-col gap-3 rounded-md border border-borde bg-superficie p-3"
    >
      <h2 id="titulo-descubrimiento" className="text-sm font-semibold">
        Descubrimiento de videos
      </h2>
      {descubrimiento.isPending ? (
        <Esqueleto className="h-12 w-full" etiqueta="Buscando videos…" />
      ) : descubrimiento.isError && !datos ? (
        <div className="flex flex-col gap-2">
          <AvisoEnLinea tipo="error">{mensajeDeError(descubrimiento.error)}</AvisoEnLinea>
          <div>
            <Boton onClick={() => void descubrimiento.refetch()}>Reintentar</Boton>
          </div>
        </div>
      ) : datos ? (
        <>
          {descubrimiento.isError ? (
            <AvisoDesactualizado
              error={descubrimiento.error}
              onReintentar={() => void descubrimiento.refetch()}
            />
          ) : null}
          <div>
            <h3 className="mb-1 text-xs font-semibold text-secundario">
              Videos sin episodio ({datos.videosNuevos.length})
            </h3>
            {datos.videosNuevos.length === 0 ? (
              <p className="text-xs text-secundario">
                No hay videos nuevos en <code>out/</code> ni en <code>projects/</code>.
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {datos.videosNuevos.map((video) => (
                  <li
                    key={video.ruta}
                    className="flex flex-wrap items-center gap-2 rounded-sm border border-borde px-2 py-1"
                  >
                    <Film size={14} aria-hidden={true} className="text-secundario" />
                    <span className="min-w-0 flex-1 text-sm break-all">{nombreDe(video.ruta)}</span>
                    <Boton
                      onClick={() => fijarNuevo(video.ruta)}
                      aria-label={`Crear episodio con ${nombreDe(video.ruta)}`}
                      icono={<FilePlus2 size={14} aria-hidden={true} />}
                    >
                      Crear episodio
                    </Boton>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <h3 className="mb-1 text-xs font-semibold text-secundario">
              Versiones nuevas ({datos.versionesNuevas.length})
            </h3>
            {datos.versionesNuevas.length === 0 ? (
              <p className="text-xs text-secundario">
                Ningún episodio tiene una versión más nueva de su video.
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {datos.versionesNuevas.map((version) => {
                  const episodio = episodioDe(version.episodioId);
                  const bloqueado = !episodio || episodio.soloLectura;
                  return (
                    <li
                      key={`${version.episodioId}-${version.version}`}
                      className="flex flex-wrap items-center gap-2 rounded-sm border border-borde px-2 py-1"
                    >
                      <span className="min-w-0 flex-1 text-sm break-words">
                        <span className="font-medium">{version.episodioId}</span> usa v
                        {version.versionActual}; existe v{version.version}.
                        {bloqueado ? (
                          <span className="block text-xs text-secundario">
                            No se puede cambiar: ya hay algo en una plataforma o una subida abierta.
                          </span>
                        ) : null}
                      </span>
                      <Boton
                        onClick={() => {
                          fijarError(null);
                          fijarCambiando(version);
                        }}
                        disabled={bloqueado}
                        aria-label={`Usar v${version.version} del video de ${version.episodioId}`}
                      >
                        Usar v{version.version} del video
                      </Boton>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <p className="text-xs text-secundario">Portadas encontradas: {datos.portadas.length}.</p>
        </>
      ) : null}

      <DialogoNuevoEpisodio
        abierto={nuevo !== null}
        onCerrar={() => fijarNuevo(null)}
        videos={datos?.videosNuevos ?? []}
        portadas={datos?.portadas ?? []}
        videoInicial={nuevo ?? undefined}
      />
      <Dialogo
        abierto={cambiando !== null}
        onCambiar={(valor) => !valor && fijarCambiando(null)}
        titulo={cambiando ? `Usar v${cambiando.version} del video` : "Usar otra versión"}
        descripcion="Cambiar de video invalida la aprobación: habrá que revisar y aprobar de nuevo."
        confirmar={{
          etiqueta: "Usar esta versión",
          onClick: () => cambiando && void usarVersion(cambiando),
          cargando: enviando,
          deshabilitado: !episodioCambiando,
        }}
      >
        {cambiando ? (
          <p className="text-sm break-words">
            {cambiando.episodioId} pasará de v{cambiando.versionActual} a v{cambiando.version} (
            {nombreDe(cambiando.ruta)}).
            {episodioCambiando?.aprobacion ? " Tiene una aprobación que se perderá." : ""}
          </p>
        ) : null}
        {error ? <AvisoEnLinea tipo="error">{error}</AvisoEnLinea> : null}
      </Dialogo>
    </section>
  );
}
