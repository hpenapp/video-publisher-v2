import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { api, ErrorApi, mensajeDeError } from "../api/cliente.ts";
import { claves } from "../api/consultas.ts";
import type { EpisodioVista } from "../api/tipos.ts";
import { AvisoEnLinea, useAvisos } from "../ui/Avisos.tsx";
import { Boton } from "../ui/Boton.tsx";
import { refrescarEpisodio } from "./refrescar.ts";

/** Lo que hay de nuevo en `out/` y el botón para usarlo de una vez. */
export function AvisoVersionOut({ episodio, sucio }: { episodio: EpisodioVista; sucio: boolean }) {
  const cliente = useQueryClient();
  const { avisar } = useAvisos();
  const [enviando, fijarEnviando] = useState(false);
  const [error, fijarError] = useState<string | null>(null);
  const enCurso = useRef(false);

  const salida = episodio.versionOut;
  if (!salida) return null;
  // Solo lo nuevo: mandar `portada: null` borraría la portada.
  const video = salida.videoNuevo ? salida.video : null;
  const portada = salida.portadaNueva ? salida.portada : null;
  if (!video && !portada) return null;

  const [titulo, boton] =
    video && portada
      ? ["Hay un video y una portada nuevos en out/", "Usar versión de out/"]
      : video
        ? ["Hay un video nuevo en out/", "Usar video de out/"]
        : ["Hay una portada nueva en out/", "Usar portada de out/"];

  async function usar() {
    // Barrera síncrona: un segundo clic antes de que el botón repinte no envía otra petición.
    if (enCurso.current) return;
    enCurso.current = true;
    fijarEnviando(true);
    fijarError(null);
    try {
      const resultado = await api.editar(episodio.id, {
        version: episodio.version,
        ...(video ? { video } : {}),
        ...(portada ? { portada } : {}),
      });
      cliente.setQueryData(claves.episodio(episodio.id), resultado.episodio);
      avisar(
        "exito",
        resultado.invalidada
          ? "Actualizado desde out/. La aprobación quedó sin efecto: hay que aprobar de nuevo."
          : "Actualizado desde out/.",
      );
      await Promise.all([
        refrescarEpisodio(cliente, episodio.id),
        cliente.invalidateQueries({ queryKey: claves.descubrimiento }),
        cliente.invalidateQueries({ queryKey: claves.resumen }),
      ]);
    } catch (causa) {
      fijarError(mensajeDeError(causa));
      // Si alguien más lo cambió, se trae lo último para poder reintentar.
      if (causa instanceof ErrorApi && causa.codigo === "version_obsoleta") {
        await refrescarEpisodio(cliente, episodio.id);
      }
    } finally {
      enCurso.current = false;
      fijarEnviando(false);
    }
  }

  return (
    <>
      <AvisoEnLinea tipo="info">
        <p className="font-medium">{titulo}</p>
        {video ? <p className="wrap-anywhere">Video: {video}</p> : null}
        {portada ? <p className="wrap-anywhere">Portada: {portada}</p> : null}
        {episodio.aprobacion !== null ? (
          <p>El episodio está aprobado: al usarlo habrá que volver a aprobarlo.</p>
        ) : null}
        {sucio ? <p>Guarda o descarta tus cambios antes de usarlo.</p> : null}
        <Boton className="mt-2" disabled={sucio} cargando={enviando} onClick={() => void usar()}>
          {boton}
        </Boton>
      </AvisoEnLinea>
      {error ? <AvisoEnLinea tipo="error">{error}</AvisoEnLinea> : null}
    </>
  );
}
