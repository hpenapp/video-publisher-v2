import { type QueryClient, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link2, RefreshCw } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { formatearFechaHora } from "../../compartido/fechas.ts";
import { NOMBRES_RED } from "../../compartido/redes.ts";
import { api, mensajeDeError } from "../api/cliente.ts";
import { claves, useExternos } from "../api/consultas.ts";
import type {
  PendienteExterno,
  PostExterno,
  SugerenciaExterno,
  VistaExternos,
} from "../api/tipos.ts";
import { AvisoEnLinea } from "../ui/Avisos.tsx";
import { Boton } from "../ui/Boton.tsx";
import { Dialogo } from "../ui/Dialogo.tsx";
import { Esqueleto } from "../ui/Esqueleto.tsx";
import { IconoRed } from "../ui/IconoRed.tsx";
import { Vacio } from "../ui/Vacio.tsx";

const SELECTOR =
  "w-full min-h-11 rounded-sm border border-borde bg-superficie px-2 text-base text-texto md:min-h-8 md:text-sm";

const MOTIVOS: Record<SugerenciaExterno["motivo"], string> = {
  url: "Sugerido por enlace",
  fecha_y_texto: "Sugerido por fecha y texto",
  fecha: "Sugerido por fecha",
  texto: "Sugerido por texto",
};

/** Solo se enlazan direcciones http(s): nunca `javascript:` ni otros esquemas. */
const ESQUEMA_SEGURO = /^https?:\/\//i;

function extracto(texto: string, largo = 60): string {
  const limpio = texto.replace(/\s+/g, " ").trim();
  return limpio.length > largo ? `${limpio.slice(0, largo - 1)}…` : limpio;
}

function etiquetaDePost(post: PostExterno): string {
  const fecha = post.publicadoEn ? formatearFechaHora(post.publicadoEn) : "sin fecha";
  const texto = extracto(post.texto);
  return `${fecha} · ${texto === "" ? post.id : texto}`;
}

function textoDeVinculo(lecturas: number): string {
  return lecturas > 0
    ? "Vinculado: ya hay métricas de esa publicación."
    : "Vinculado: las métricas llegarán en la próxima lectura.";
}

/** Quita de lo ya cargado el post vinculado, sin volver a preguntar a Zernio. */
function retirarPost(cliente: QueryClient, red: PendienteExterno["red"], postId: string): void {
  cliente.setQueryData<VistaExternos>(claves.externos, (previa) =>
    previa
      ? {
          ...previa,
          posts: { ...previa.posts, [red]: previa.posts[red].filter((p) => p.id !== postId) },
        }
      : previa,
  );
}

/** Quita el episodio ya vinculado, para que no reaparezca al reabrir el diálogo. */
function retirarPendiente(cliente: QueryClient, episodioId: string, red: string): void {
  cliente.setQueryData<VistaExternos>(claves.externos, (previa) =>
    previa
      ? {
          ...previa,
          pendientes: previa.pendientes.filter((p) => p.episodioId !== episodioId || p.red !== red),
        }
      : previa,
  );
}

function FilaPendiente({
  pendiente,
  posts,
}: {
  pendiente: PendienteExterno;
  posts: PostExterno[];
}) {
  const cliente = useQueryClient();
  const id = useId();
  const [elegido, fijarElegido] = useState(pendiente.sugerencia?.postId ?? "");
  // Guarda síncrona: dos clics seguidos caben antes de que React pinte `isPending`.
  const enVuelo = useRef(false);
  // La fila vinculada conserva su post aunque ya no esté entre los disponibles.
  const [vinculado, fijarVinculado] = useState<PostExterno | null>(null);
  const opciones = vinculado ? [vinculado, ...posts.filter((p) => p.id !== vinculado.id)] : posts;
  const post = vinculado ?? posts.find((p) => p.id === elegido) ?? null;
  const montada = useRef(false);
  const yaVinculada = useRef(false);
  const { episodioId, red } = pendiente;
  // La fila se retira al desmontarse (cerrar el diálogo), no antes: debe mostrar el éxito.
  useEffect(() => {
    montada.current = true;
    return () => {
      montada.current = false;
      if (yaVinculada.current) retirarPendiente(cliente, episodioId, red);
    };
  }, [cliente, episodioId, red]);
  const vincular = useMutation({
    mutationFn: (destino: PostExterno) =>
      api.vincularExterno({
        episodioId: pendiente.episodioId,
        red: pendiente.red,
        idRemoto: destino.id,
        url: destino.url,
      }),
    onSuccess: (_resultado, destino) => {
      yaVinculada.current = true;
      fijarVinculado(destino);
      retirarPost(cliente, red, destino.id);
      // Si el diálogo se cerró mientras respondía, ya no habrá desmontaje que la retire.
      if (!montada.current) retirarPendiente(cliente, episodioId, red);
      return Promise.all([
        cliente.invalidateQueries({ queryKey: claves.metricasTodas }),
        cliente.invalidateQueries({ queryKey: claves.resumen }),
        cliente.invalidateQueries({ queryKey: claves.embudo }),
        cliente.invalidateQueries({ queryKey: claves.episodios }),
        cliente.invalidateQueries({ queryKey: claves.comentariosTodos }),
      ]);
    },
    onSettled: () => {
      enVuelo.current = false;
    },
  });

  function pulsar() {
    if (enVuelo.current || vinculado !== null || post === null) return;
    enVuelo.current = true;
    vincular.mutate(post);
  }

  return (
    <li className="flex flex-col gap-2 rounded-md border border-borde bg-superficie p-3">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
        <span className="font-semibold">
          Episodio {pendiente.numero} · {pendiente.episodioId}
        </span>
        <span className="flex items-center gap-1 text-secundario">
          <IconoRed red={pendiente.red} />
          {NOMBRES_RED[pendiente.red]}
        </span>
        <span className="text-xs text-secundario">
          {formatearFechaHora(pendiente.fechaEfectiva)}
        </span>
        {pendiente.sugerencia ? (
          <span className="inline-flex items-center rounded-sm bg-elevada px-1.5 py-0.5 text-xs font-medium text-aprobado">
            {MOTIVOS[pendiente.sugerencia.motivo]}
          </span>
        ) : null}
      </div>
      {pendiente.textoEpisodio.trim() !== "" ? (
        <p className="break-words text-xs text-secundario">
          {extracto(pendiente.textoEpisodio, 140)}
        </p>
      ) : null}
      {opciones.length === 0 ? (
        <p className="text-xs text-secundario">
          No hay publicaciones de {NOMBRES_RED[pendiente.red]} disponibles. Pulsa «Sincronizar con
          Zernio».
        </p>
      ) : (
        <div className="flex flex-col gap-1 text-xs font-medium text-secundario">
          <label htmlFor={id}>Publicación en {NOMBRES_RED[pendiente.red]}</label>
          <select
            id={id}
            className={SELECTOR}
            value={post?.id ?? ""}
            disabled={vinculado !== null}
            onChange={(e) => fijarElegido(e.target.value)}
          >
            <option value="">Elige una publicación…</option>
            {opciones.map((p) => (
              <option key={p.id} value={p.id}>
                {etiquetaDePost(p)}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Boton
          variante="primario"
          icono={<Link2 size={16} aria-hidden={true} />}
          cargando={vincular.isPending}
          disabled={post === null || vinculado !== null}
          onClick={pulsar}
        >
          Vincular
        </Boton>
        {post?.url && ESQUEMA_SEGURO.test(post.url) ? (
          <a
            href={post.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center text-sm text-acento underline md:min-h-8"
          >
            Ver publicación
          </a>
        ) : null}
      </div>
      {vincular.isSuccess ? (
        <p role="status" className="text-xs text-secundario">
          {textoDeVinculo(vincular.data.lecturas)}
        </p>
      ) : null}
      {vincular.isError ? (
        <AvisoEnLinea tipo="error">{mensajeDeError(vincular.error)}</AvisoEnLinea>
      ) : null}
    </li>
  );
}

function Contenido({ datos }: { datos: VistaExternos }) {
  if (!datos.disponible) {
    return (
      <AvisoEnLinea tipo="info">
        Esta función necesita el modo de publicación real y la clave de Zernio (
        <code>ZERNIO_API_KEY</code>). Mientras tanto no hay publicaciones externas que leer.
      </AvisoEnLinea>
    );
  }
  return (
    <>
      {Object.entries(datos.errores).map(([red, mensaje]) => (
        <AvisoEnLinea key={red} tipo="info">
          {NOMBRES_RED[red as keyof typeof NOMBRES_RED] ?? red}: {mensaje}
        </AvisoEnLinea>
      ))}
      {datos.pendientes.length === 0 ? (
        <Vacio
          icono={Link2}
          titulo="No hay nada por vincular"
          descripcion="Todos los episodios publicados de Instagram y TikTok ya tienen su publicación enlazada."
        />
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Episodios por vincular">
          {datos.pendientes.map((p) => (
            <FilaPendiente
              key={`${p.episodioId}:${p.red}`}
              pendiente={p}
              posts={datos.posts[p.red] ?? []}
            />
          ))}
        </ul>
      )}
    </>
  );
}

function CuerpoDialogo() {
  const cliente = useQueryClient();
  const consulta = useExternos(true);
  const enVuelo = useRef(false);
  const sincronizar = useMutation({
    mutationFn: () => api.sincronizarExternos(),
    onSuccess: () => cliente.invalidateQueries({ queryKey: claves.externos }),
    onSettled: () => {
      enVuelo.current = false;
    },
  });

  function pulsar() {
    if (enVuelo.current) return;
    enVuelo.current = true;
    sincronizar.mutate();
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Boton
          icono={<RefreshCw size={16} aria-hidden={true} />}
          cargando={sincronizar.isPending}
          onClick={pulsar}
        >
          Sincronizar con Zernio
        </Boton>
      </div>
      {sincronizar.isSuccess ? (
        <p role="status" className="text-xs text-secundario">
          {sincronizar.data.iniciadas.length > 0
            ? "Sincronización pedida; actualizando la lista."
            : "No se inició ninguna sincronización."}
        </p>
      ) : null}
      {sincronizar.isError ? (
        <AvisoEnLinea tipo="error">{mensajeDeError(sincronizar.error)}</AvisoEnLinea>
      ) : null}
      {consulta.isPending ? (
        <Esqueleto className="h-24 w-full" etiqueta="Cargando publicaciones externas" />
      ) : null}
      {consulta.isError ? (
        <AvisoEnLinea tipo="error">{mensajeDeError(consulta.error)}</AvisoEnLinea>
      ) : null}
      {consulta.data ? <Contenido datos={consulta.data} /> : null}
    </>
  );
}

/** Vincula a un episodio las publicaciones de Instagram y TikTok hechas fuera de la app. */
export function VincularExternos({
  abierto,
  onCerrar,
}: {
  abierto: boolean;
  onCerrar: () => void;
}) {
  // Montado solo al abrir: así no se pide `/api/metricas/externos` antes de tiempo.
  if (!abierto) return null;
  return (
    <Dialogo
      abierto
      onCambiar={(valor) => {
        if (!valor) onCerrar();
      }}
      titulo="Vincular publicaciones externas"
      descripcion="Enlaza a su episodio los videos de Instagram y TikTok publicados fuera de la app, para medirlos en Analytics."
      cancelar="Cerrar"
      ancho="amplio"
    >
      <CuerpoDialogo />
    </Dialogo>
  );
}
