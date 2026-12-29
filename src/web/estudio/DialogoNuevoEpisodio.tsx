import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import { DESFASE, diaCdmx, esFechaHora, sumarDias } from "../../compartido/fechas.ts";
import { api, mensajeDeError } from "../api/cliente.ts";
import { claves, useEpisodios } from "../api/consultas.ts";
import type { Descubrimiento } from "../api/tipos.ts";
import { AvisoEnLinea, useAvisos } from "../ui/Avisos.tsx";
import { Campo, Entrada } from "../ui/Campo.tsx";
import { Dialogo } from "../ui/Dialogo.tsx";

interface Props {
  abierto: boolean;
  onCerrar: () => void;
  videos: Descubrimiento["videosNuevos"];
  portadas: Descubrimiento["portadas"];
  /** Ruta del video que se propone; si falta, el primero de la lista. */
  videoInicial?: string | undefined;
}

const SELECTOR =
  "w-full min-h-11 rounded-sm border border-control bg-superficie px-2 text-base text-texto md:min-h-8 md:text-sm";

const nombreDe = (ruta: string) => ruta.split("/").slice(-1)[0] ?? ruta;

/** Fecha propuesta: el día siguiente al último episodio (o mañana) a las 15:00. */
export function fechaPropuesta(
  ultima: string | null,
  ahora: Date,
): { fecha: string; hora: string } {
  const base = ultima ? diaCdmx(ultima) : diaCdmx(ahora);
  return { fecha: sumarDias(base, 1), hora: "15:00" };
}

/** Une los campos `date` y `time` en el formato guardado (CDMX, sin horario de verano). */
export const aFechaGuardada = (fecha: string, hora: string): string =>
  `${fecha}T${hora}:00${DESFASE}`;

function Contenido({ onCerrar, videos, portadas, videoInicial }: Omit<Props, "abierto">) {
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const { avisar } = useAvisos();
  const { data } = useEpisodios();
  const ultima =
    (data?.episodios ?? [])
      .map((e) => e.fechaHora)
      .sort()
      .at(-1) ?? null;
  const propuesta = fechaPropuesta(ultima, new Date());

  const [video, fijarVideo] = useState(videoInicial ?? videos[0]?.ruta ?? "");
  const portadaDe = (ruta: string) => {
    const slug = videos.find((v) => v.ruta === ruta)?.slug;
    if (!slug) return "";
    // La portada va junto al video; así «1-leon» no toma la de «11-leon».
    return portadas.find((p) => p.ruta.startsWith(`out/${slug}/`))?.ruta ?? "";
  };
  const [portada, fijarPortada] = useState(() => portadaDe(video));
  const [fecha, fijarFecha] = useState(propuesta.fecha);
  const [hora, fijarHora] = useState(propuesta.hora);
  const [error, fijarError] = useState<string | null>(null);
  const [enviando, fijarEnviando] = useState(false);
  const enCurso = useRef(false);

  const fechaHora = aFechaGuardada(fecha, hora);
  const valida = video !== "" && esFechaHora(fechaHora);

  async function crear() {
    if (enCurso.current || !valida) return;
    enCurso.current = true;
    fijarEnviando(true);
    fijarError(null);
    try {
      const episodio = await api.crearEpisodio({
        video,
        portada: portada === "" ? null : portada,
        fechaHora,
      });
      await Promise.all([
        cliente.invalidateQueries({ queryKey: claves.episodios }),
        cliente.invalidateQueries({ queryKey: claves.descubrimiento }),
        cliente.invalidateQueries({ queryKey: claves.resumen }),
      ]);
      avisar("exito", `Se creó ${episodio.id} como borrador.`);
      onCerrar();
      void navegar(`/estudio/${encodeURIComponent(episodio.id)}`);
    } catch (causa) {
      fijarError(mensajeDeError(causa));
    } finally {
      enCurso.current = false;
      fijarEnviando(false);
    }
  }

  return (
    <Dialogo
      abierto
      onCambiar={(valor) => !valor && onCerrar()}
      titulo="Nuevo episodio"
      descripcion="Se crea como borrador, con los textos vacíos, a partir de un video de out/. El número sale de su carpeta."
      confirmar={{
        etiqueta: "Crear episodio",
        onClick: () => void crear(),
        deshabilitado: !valida,
        cargando: enviando,
      }}
    >
      <Campo id="nuevo-video" etiqueta="Video">
        <select
          id="nuevo-video"
          className={SELECTOR}
          value={video}
          onChange={(e) => {
            fijarVideo(e.target.value);
            fijarPortada(portadaDe(e.target.value));
          }}
        >
          {videos.map((v) => (
            <option key={v.ruta} value={v.ruta}>
              {nombreDe(v.ruta)}
            </option>
          ))}
        </select>
      </Campo>
      <Campo id="nuevo-portada" etiqueta="Portada">
        <select
          id="nuevo-portada"
          className={SELECTOR}
          value={portada}
          onChange={(e) => fijarPortada(e.target.value)}
        >
          <option value="">Sin portada</option>
          {portadas.map((p) => (
            <option key={p.ruta} value={p.ruta}>
              {nombreDe(p.ruta)}
            </option>
          ))}
        </select>
      </Campo>
      <div className="grid gap-2 sm:grid-cols-2">
        <Campo
          id="nuevo-fecha"
          etiqueta="Día de salida"
          error={esFechaHora(fechaHora) ? null : "Elige un día y una hora válidos."}
        >
          <Entrada
            id="nuevo-fecha"
            type="date"
            value={fecha}
            aria-invalid={esFechaHora(fechaHora) ? undefined : true}
            aria-describedby={esFechaHora(fechaHora) ? undefined : "nuevo-fecha-error"}
            onChange={(e) => fijarFecha(e.target.value)}
          />
        </Campo>
        <Campo id="nuevo-hora" etiqueta="Hora (CDMX)">
          <Entrada
            id="nuevo-hora"
            type="time"
            value={hora}
            onChange={(e) => fijarHora(e.target.value)}
          />
        </Campo>
      </div>
      {error ? <AvisoEnLinea tipo="error">{error}</AvisoEnLinea> : null}
    </Dialogo>
  );
}

export function DialogoNuevoEpisodio({ abierto, ...resto }: Props) {
  return abierto ? <Contenido {...resto} /> : null;
}
