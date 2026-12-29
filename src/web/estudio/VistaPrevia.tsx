import { Film, Image as IconoImagen } from "lucide-react";
import { useState } from "react";
import type { EpisodioVista } from "../api/tipos.ts";
import { Vacio } from "../ui/Vacio.tsx";

type Modo = "video" | "portada";

/** La portada se versiona con su propio hash: reemplazarla sola ya refresca la imagen. */
export function urlDePortada(base: string, id: string, sha256: string | null): string {
  const url = `${base}/${encodeURIComponent(id)}/portada`;
  return sha256 ? `${url}?v=${encodeURIComponent(sha256)}` : url;
}

/** Lo que necesita la vista previa: sirve para un episodio y para un entrante de la bandeja. */
export type MediosPrevia = Pick<
  EpisodioVista,
  "id" | "videoSha256" | "medios" | "portada" | "portadaSha256"
>;

/** Reproductor 9:16 con alternador Video / Portada. `base` es el prefijo de `/media`. */
export function VistaPrevia({
  episodio,
  base = "/media",
  compacta = false,
}: {
  episodio: MediosPrevia;
  base?: string;
  /** Más baja, para listas con varios videos. */
  compacta?: boolean;
}) {
  const [modo, fijarModo] = useState<Modo>("video");
  const version = episodio.videoSha256.slice(0, 8);
  const urlVideo = `${base}/${encodeURIComponent(episodio.id)}/video?v=${version}`;
  const urlPortada = urlDePortada(base, episodio.id, episodio.portadaSha256);
  const caja = `mx-auto aspect-[9/16] w-[min(100%,calc(var(--alto-previa)*9/16))] overflow-hidden rounded-md border border-borde bg-black ${
    compacta
      ? "[--alto-previa:40vh] md:[--alto-previa:min(48vh,420px)]"
      : "[--alto-previa:40vh] md:[--alto-previa:min(65vh,640px)]"
  }`;

  return (
    <section aria-label="Vista previa" className="flex flex-col gap-2">
      <fieldset className="m-0 mx-auto inline-flex rounded-sm border border-borde bg-superficie p-0.5">
        <legend className="sr-only">Qué mostrar</legend>
        {(
          [
            ["video", "Video", Film],
            ["portada", "Portada", IconoImagen],
          ] as const
        ).map(([valor, etiqueta, Icono]) => (
          <button
            key={valor}
            type="button"
            aria-pressed={modo === valor}
            onClick={() => fijarModo(valor)}
            className={`inline-flex min-h-11 items-center gap-1.5 rounded-sm px-3 text-sm font-medium md:min-h-7 ${
              modo === valor ? "bg-fondo text-acento" : "text-secundario hover:text-texto"
            }`}
          >
            <Icono size={14} aria-hidden={true} />
            {etiqueta}
          </button>
        ))}
      </fieldset>

      {modo === "video" ? (
        episodio.medios.video ? (
          // biome-ignore lint/a11y/useMediaCaption: los episodios no traen pista de subtítulos
          <video
            key={urlVideo}
            className={`${caja} object-contain`}
            controls
            playsInline
            preload="metadata"
            poster={episodio.medios.portada ? urlPortada : undefined}
            src={urlVideo}
            aria-label={`Video de ${episodio.id}`}
          />
        ) : (
          <div className={`${caja} flex items-center justify-center bg-superficie`}>
            <Vacio
              icono={Film}
              titulo="Falta el video"
              descripcion="El archivo no está en la carpeta de contenido."
            />
          </div>
        )
      ) : episodio.medios.portada ? (
        <img
          className={`${caja} object-contain`}
          src={urlPortada}
          alt={`Portada de ${episodio.id}`}
        />
      ) : (
        <div className={`${caja} flex items-center justify-center bg-superficie`}>
          <Vacio
            icono={IconoImagen}
            titulo={episodio.portada === null ? "Sin portada" : "Falta la portada"}
          />
        </div>
      )}
    </section>
  );
}
