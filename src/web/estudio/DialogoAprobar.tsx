import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { formatearFechaHora } from "../../compartido/fechas.ts";
import { NOMBRES_RED, REDES } from "../../compartido/redes.ts";
import { api, mensajeDeError } from "../api/cliente.ts";
import { claves } from "../api/consultas.ts";
import type { EpisodioVista } from "../api/tipos.ts";
import { AvisoEnLinea, useAvisos } from "../ui/Avisos.tsx";
import { Casilla } from "../ui/Campo.tsx";
import { Dialogo } from "../ui/Dialogo.tsx";
import { IconoRed } from "../ui/IconoRed.tsx";
import { refrescarEpisodio } from "./refrescar.ts";
import { urlDePortada } from "./VistaPrevia.tsx";

interface Props {
  episodio: EpisodioVista;
  abierto: boolean;
  onCerrar: () => void;
}

function Contenido({ episodio, onCerrar }: Omit<Props, "abierto">) {
  const cliente = useQueryClient();
  const { avisar } = useAvisos();
  const [revise, fijarRevise] = useState(false);
  const [enviando, fijarEnviando] = useState(false);
  const [error, fijarError] = useState<string | null>(null);
  const enCurso = useRef(false);

  async function aprobar() {
    // Barrera síncrona: un segundo clic antes de que el botón repinte no envía otra petición.
    if (enCurso.current) return;
    enCurso.current = true;
    fijarEnviando(true);
    fijarError(null);
    try {
      const aprobado = await api.aprobar(episodio.id, {
        version: episodio.version,
        huella: episodio.huellaActual,
        textoDelSi: "sí",
      });
      cliente.setQueryData(claves.episodio(episodio.id), aprobado);
      await refrescarEpisodio(cliente, episodio.id);
      avisar("exito", "Aprobado: lo que ves es lo que se firmó.");
      onCerrar();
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
      titulo="Aprobar el episodio"
      descripcion="La aprobación firma el video, la portada, la fecha y los textos de las cuatro redes. Si cambias algo después, se pierde."
      ancho="amplio"
      pie={
        <Casilla
          id="aprobar-revise"
          etiqueta="Revisé el video y los textos"
          marcada={revise}
          onCambiar={fijarRevise}
        />
      }
      confirmar={{
        etiqueta: "Aprobar",
        onClick: () => void aprobar(),
        deshabilitado: !revise,
        cargando: enviando,
      }}
    >
      {episodio.medios.portada ? (
        <img
          src={urlDePortada("/media", episodio.id, episodio.portadaSha256)}
          alt={`Portada de ${episodio.id}`}
          className="aspect-[9/16] w-24 shrink-0 self-center rounded-sm border border-borde bg-black object-contain"
        />
      ) : null}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        <dt className="text-secundario">Episodio</dt>
        <dd className="min-w-0 break-words">{episodio.id}</dd>
        <dt className="text-secundario">Sale</dt>
        <dd>{formatearFechaHora(episodio.fechaHora)}</dd>
        <dt className="text-secundario">Video</dt>
        <dd className="min-w-0 break-all">{episodio.video.split("/").slice(-1)[0]}</dd>
        <dt className="text-secundario">Portada</dt>
        <dd className="min-w-0 break-all">
          {episodio.portada ? episodio.portada.split("/").slice(-1)[0] : "Sin portada"}
        </dd>
        <dt className="text-secundario">Para niños</dt>
        <dd>{episodio.madeForKids ? "Sí" : "No"}</dd>
        <dt className="text-secundario">Uso de IA</dt>
        <dd>{episodio.aiDisclosure ? "Declarado" : "No declarado"}</dd>
      </dl>
      <ul className="flex flex-col gap-1.5">
        {REDES.map((red) => {
          const p = episodio.redes[red];
          return (
            <li key={red} className="rounded-sm border border-borde p-2 text-sm">
              <p className="flex items-center gap-1.5 font-medium">
                <IconoRed red={red} />
                {NOMBRES_RED[red]}
                {p.fechaHora ? (
                  <span className="text-xs font-normal text-secundario">
                    · {formatearFechaHora(p.fechaHora)}
                  </span>
                ) : null}
              </p>
              {p.titulo ? <p className="break-words font-medium">{p.titulo}</p> : null}
              <p className="whitespace-pre-line break-words text-secundario">{p.textoCompleto}</p>
            </li>
          );
        })}
      </ul>
      {error ? <AvisoEnLinea tipo="error">{error}</AvisoEnLinea> : null}
    </Dialogo>
  );
}

export function DialogoAprobar({ abierto, ...resto }: Props) {
  return abierto ? <Contenido {...resto} /> : null;
}
