import { Copy, ExternalLink } from "lucide-react";
import { textoCompleto } from "../../compartido/contadores.ts";
import { formatearFechaHora } from "../../compartido/fechas.ts";
import { etiquetaFranja } from "../../compartido/metricas.ts";
import { NOMBRES_RED, REGLAS_RED, type Red } from "../../compartido/redes.ts";
import type { Problema } from "../../compartido/tipos.ts";
import { useMejoresHoras } from "../api/consultas.ts";
import type { EpisodioVista } from "../api/tipos.ts";
import { AvisoEnLinea } from "../ui/Avisos.tsx";
import { Boton } from "../ui/Boton.tsx";
import { AreaTexto, Campo, Casilla, Entrada } from "../ui/Campo.tsx";
import { Insignia } from "../ui/Insignia.tsx";
import { Contador } from "./Contador.tsx";
import {
  aFechaHora,
  type Formulario,
  type FormularioRed,
  hashtagsDe,
  idCampo,
} from "./formulario.ts";

/** Solo enlaces http(s) llegan a un `href` (el servidor y la CSP ya lo cubren; esto es la segunda barrera). */
const ENLACE_WEB = /^https?:\/\//;

const mensajes = (problemas: readonly Problema[], red: Red, campo: string) =>
  problemas
    .filter((p) => p.nivel === "error" && p.red === red && p.campo === campo)
    .map((p) => p.mensaje)
    .join(" ") || null;

interface PropsRed {
  episodio: EpisodioVista;
  red: Red;
  valores: FormularioRed;
  problemas: readonly Problema[];
  soloLectura: boolean;
  onCambiar: (cambios: Partial<FormularioRed>) => void;
  onCopiar: () => void;
}

/** Qué sabe Zernio de la publicación: la app lo consulta sola cada pocos minutos. */
function EstadoRemoto({ publicacion }: { publicacion: EpisodioVista["redes"][Red] }) {
  const { estado, idRemoto } = publicacion;
  const texto =
    estado === "programado" && idRemoto
      ? `Programado en Zernio para el ${formatearFechaHora(publicacion.fechaEfectiva)}. La app revisa su estado sola.`
      : estado === "publicado" && idRemoto
        ? "Zernio confirmó que se publicó."
        : estado === "error" && idRemoto
          ? "Zernio no publicó este post: revisa el aviso."
          : "Se programará en Zernio al elegir «Programar / Subir».";
  return (
    <p className="text-xs text-secundario" data-estado-remoto={estado}>
      <strong>Estado en Zernio:</strong> {texto}
    </p>
  );
}

/** Campos de una red. En solo lectura son `readOnly` (no `disabled`): se pueden seleccionar y copiar. */
export function EditorRed({
  episodio,
  red,
  valores,
  problemas,
  soloLectura,
  onCambiar,
  onCopiar,
}: PropsRed) {
  const publicacion = episodio.redes[red];
  const hashtags = hashtagsDe(valores.hashtags);
  const completo = textoCompleto(red, valores.texto, hashtags);
  const reglas = REGLAS_RED[red];
  const errorTitulo = mensajes(problemas, red, "titulo");
  const errorTexto = mensajes(problemas, red, "texto");
  const errorHashtags = mensajes(problemas, red, "hashtags");
  const errorFecha = mensajes(problemas, red, "fechaHora");
  const enlace = (campo: string) => idCampo(red, campo);
  // Solo una sugerencia: nunca cambia la fecha. Sin datos suficientes no se muestra nada.
  const horas = useMejoresHoras(publicacion.programaPorApi);
  const mejor = horas.data?.redes.find((r) => r.red === red);
  const sugerida = mejor?.estado === "suficiente" ? mejor.propias[0] : undefined;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <Insignia estado={publicacion.estadoVisible} />
        <span className="text-xs text-secundario">
          Sale el {formatearFechaHora(publicacion.fechaEfectiva)}
        </span>
        {publicacion.url && ENLACE_WEB.test(publicacion.url) ? (
          <a
            href={publicacion.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-1 text-xs text-acento underline md:min-h-0"
          >
            <ExternalLink size={12} aria-hidden={true} />
            Ver en {NOMBRES_RED[red]}
          </a>
        ) : null}
      </div>
      {publicacion.programaPorApi ? <EstadoRemoto publicacion={publicacion} /> : null}
      {publicacion.ultimoError ? (
        <AvisoEnLinea tipo="error">{publicacion.ultimoError}</AvisoEnLinea>
      ) : null}
      {publicacion.nota ? <p className="text-xs text-secundario">{publicacion.nota}</p> : null}

      {red === "youtube" ? (
        <Campo
          id={enlace("titulo")}
          etiqueta="Título"
          error={errorTitulo}
          extra={<Contador red={red} campo="titulo" valor={valores.titulo} />}
        >
          <Entrada
            id={enlace("titulo")}
            value={valores.titulo}
            readOnly={soloLectura}
            aria-invalid={errorTitulo ? true : undefined}
            aria-describedby={errorTitulo ? `${enlace("titulo")}-error` : undefined}
            onChange={(e) => onCambiar({ titulo: e.target.value })}
          />
        </Campo>
      ) : null}

      <Campo
        id={enlace("texto")}
        etiqueta="Texto"
        error={errorTexto}
        extra={<Contador red={red} campo="texto" valor={completo} />}
        ayuda="El contador incluye los hashtags, que se añaden al final."
      >
        <AreaTexto
          id={enlace("texto")}
          rows={7}
          value={valores.texto}
          readOnly={soloLectura}
          aria-invalid={errorTexto ? true : undefined}
          aria-describedby={errorTexto ? `${enlace("texto")}-error` : `${enlace("texto")}-ayuda`}
          onChange={(e) => onCambiar({ texto: e.target.value })}
        />
      </Campo>

      <Campo
        id={enlace("hashtags")}
        etiqueta="Hashtags"
        error={errorHashtags}
        extra={
          <span className="text-xs text-secundario tabular-nums">
            {hashtags.length} de {reglas.hashtagsMinimo} a {reglas.hashtagsMaximo}
          </span>
        }
        ayuda="Separados por espacios; cada uno empieza con #."
      >
        <Entrada
          id={enlace("hashtags")}
          value={valores.hashtags}
          readOnly={soloLectura}
          aria-invalid={errorHashtags ? true : undefined}
          aria-describedby={
            errorHashtags ? `${enlace("hashtags")}-error` : `${enlace("hashtags")}-ayuda`
          }
          autoCapitalize="none"
          spellCheck={false}
          onChange={(e) => onCambiar({ hashtags: e.target.value })}
        />
      </Campo>

      <Campo
        id={enlace("fechaHora")}
        etiqueta={
          publicacion.programaPorApi
            ? "Fecha de programación en Zernio (opcional)"
            : "Fecha propia de esta red (opcional)"
        }
        error={errorFecha}
        ayuda={
          <>
            {valores.fechaHora === ""
              ? "Vacía: usa la fecha del episodio."
              : `Hora de Ciudad de México (${formatearFechaHora(aFechaHora(valores.fechaHora))}).`}
            {sugerida ? ` Sugerido: ${etiquetaFranja(sugerida)}.` : ""}
          </>
        }
      >
        <Entrada
          id={enlace("fechaHora")}
          type="datetime-local"
          value={valores.fechaHora}
          readOnly={soloLectura}
          onChange={(e) => onCambiar({ fechaHora: e.target.value })}
        />
      </Campo>

      <div>
        <Boton icono={<Copy size={14} aria-hidden={true} />} onClick={onCopiar}>
          Copiar texto de {NOMBRES_RED[red]}
        </Boton>
      </div>
    </div>
  );
}

interface PropsEpisodio {
  valores: Formulario;
  problemas: readonly Problema[];
  soloLectura: boolean;
  onCambiar: (
    cambios: Partial<Pick<Formulario, "fechaHora" | "madeForKids" | "aiDisclosure">>,
  ) => void;
}

/** Fecha y casillas que valen para todo el episodio. */
export function CamposEpisodio({ valores, problemas, soloLectura, onCambiar }: PropsEpisodio) {
  const errorFecha =
    problemas.find((p) => p.nivel === "error" && p.red === undefined && p.campo === "fechaHora")
      ?.mensaje ?? null;
  return (
    <div className="flex flex-col gap-2">
      <Campo
        id={idCampo("episodio", "fechaHora")}
        etiqueta="Fecha y hora de salida"
        error={errorFecha}
      >
        <Entrada
          id={idCampo("episodio", "fechaHora")}
          type="datetime-local"
          value={valores.fechaHora}
          readOnly={soloLectura}
          aria-invalid={errorFecha ? true : undefined}
          aria-describedby={errorFecha ? `${idCampo("episodio", "fechaHora")}-error` : undefined}
          onChange={(e) => onCambiar({ fechaHora: e.target.value })}
        />
      </Campo>
      <div className="flex flex-wrap gap-x-6">
        <Casilla
          id={idCampo("episodio", "madeForKids")}
          etiqueta="Contenido para niños"
          marcada={valores.madeForKids}
          soloLectura={soloLectura}
          onCambiar={(madeForKids) => onCambiar({ madeForKids })}
        />
        <Casilla
          id={idCampo("episodio", "aiDisclosure")}
          etiqueta="Declara uso de inteligencia artificial"
          marcada={valores.aiDisclosure}
          soloLectura={soloLectura}
          onCambiar={(aiDisclosure) => onCambiar({ aiDisclosure })}
        />
      </div>
    </div>
  );
}
