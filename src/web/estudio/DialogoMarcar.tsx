import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { NOMBRES_RED, type Red } from "../../compartido/redes.ts";
import { api, mensajeDeError } from "../api/cliente.ts";
import type { EpisodioVista } from "../api/tipos.ts";
import { AvisoEnLinea, useAvisos } from "../ui/Avisos.tsx";
import { Campo, Entrada } from "../ui/Campo.tsx";
import { Dialogo } from "../ui/Dialogo.tsx";
import { refrescarEpisodio } from "./refrescar.ts";

interface Props {
  episodio: EpisodioVista;
  red: Red;
  abierto: boolean;
  onCerrar: () => void;
}

function Contenido({ episodio, red, onCerrar }: Omit<Props, "abierto">) {
  const cliente = useQueryClient();
  const { avisar } = useAvisos();
  const [estado, fijarEstado] = useState<"programado" | "publicado" | null>(null);
  const [url, fijarUrl] = useState(episodio.redes[red].url ?? "");
  const [enviando, fijarEnviando] = useState(false);
  const [error, fijarError] = useState<string | null>(null);
  const enCurso = useRef(false);
  const urlLimpia = url.trim();
  // La URL es opcional: vacía vale; si hay algo, debe ser un enlace http(s).
  const urlValida = urlLimpia === "" || /^https?:\/\/\S+$/.test(urlLimpia);
  const falta = estado === null || (estado === "publicado" && !urlValida);
  // El error se dice al salir del campo, no mientras se escribe.
  const [salioDeUrl, fijarSalioDeUrl] = useState(false);
  const errorUrl =
    salioDeUrl && urlLimpia !== "" && !urlValida
      ? "El enlace debe empezar con http:// o https:// y no llevar espacios."
      : null;

  async function marcar() {
    if (estado === null || enCurso.current) return;
    enCurso.current = true;
    fijarEnviando(true);
    fijarError(null);
    try {
      await api.marcar(episodio.id, red, {
        estado,
        ...(estado === "publicado" && urlLimpia !== "" ? { url: urlLimpia } : {}),
      });
      await refrescarEpisodio(cliente, episodio.id);
      avisar("exito", `${NOMBRES_RED[red]} quedó como ${estado}.`);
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
      titulo={`Marcar ${NOMBRES_RED[red]}`}
      descripcion="Úsalo cuando ya lo hiciste a mano en la plataforma. Solo cambia el estado aquí; no envía nada."
      confirmar={{
        etiqueta: estado === null ? "Marcar" : `Marcar como ${estado}`,
        onClick: () => void marcar(),
        deshabilitado: falta,
        cargando: enviando,
      }}
    >
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-1 text-xs font-medium text-secundario">
          Estado en la plataforma
        </legend>
        {(
          [
            ["programado", "Programado"],
            ["publicado", "Publicado"],
          ] as const
        ).map(([valor, etiqueta]) => (
          <label key={valor} className="flex min-h-11 items-center gap-2 text-sm md:min-h-6">
            <input
              type="radio"
              name="marcar-estado"
              checked={estado === valor}
              onChange={() => fijarEstado(valor)}
              className="size-4 accent-[var(--acento)]"
            />
            {etiqueta}
          </label>
        ))}
      </fieldset>
      {estado === "publicado" ? (
        <Campo
          id="marcar-url"
          etiqueta="Enlace de la publicación (opcional)"
          ayuda="Opcional. Si lo pones, debe empezar con http:// o https://"
          error={errorUrl}
        >
          <Entrada
            id="marcar-url"
            type="url"
            inputMode="url"
            value={url}
            onChange={(e) => fijarUrl(e.target.value)}
            onBlur={() => fijarSalioDeUrl(true)}
            aria-invalid={errorUrl ? true : undefined}
            aria-describedby={errorUrl ? "marcar-url-error" : "marcar-url-ayuda"}
          />
        </Campo>
      ) : null}
      {error ? <AvisoEnLinea tipo="error">{error}</AvisoEnLinea> : null}
    </Dialogo>
  );
}

export function DialogoMarcar({ abierto, ...resto }: Props) {
  return abierto ? <Contenido {...resto} /> : null;
}
