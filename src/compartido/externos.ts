/**
 * Publicaciones externas de Instagram y TikTok (hechas fuera de esta app y leídas de Zernio):
 * reglas puras para sugerir a qué episodio corresponde cada una y para vincularla. Sin red ni reloj.
 */
import { fechaEfectiva } from "./estados.ts";
import { NOMBRES_RED } from "./redes.ts";
import { type Episodio, ErrorDominio, type Publicacion, type TrabajoRef } from "./tipos.ts";

export const REDES_EXTERNAS = ["instagram", "tiktok"] as const;
export type RedExterna = (typeof REDES_EXTERNAS)[number];

export type ModoExternos = "desactivada" | "simulador" | "real";

export interface PostExterno {
  /** Id del post externo en Zernio (el que sirve para pedir métricas). */
  id: string;
  red: RedExterna;
  platformPostId: string | null;
  url: string | null;
  texto: string;
  publicadoEn: string | null;
}

export interface SugerenciaExterno {
  postId: string;
  motivo: "url" | "fecha_y_texto" | "fecha" | "texto";
  confianza: "alta" | "media";
}

export interface PendienteExterno {
  episodioId: string;
  numero: number;
  red: RedExterna;
  fechaEfectiva: string;
  urlActual: string | null;
  textoEpisodio: string;
  sugerencia: SugerenciaExterno | null;
}

export interface VistaExternos {
  modo: ModoExternos;
  disponible: boolean;
  pendientes: PendienteExterno[];
  posts: Record<RedExterna, PostExterno[]>;
  errores: Partial<Record<RedExterna, string>>;
}

export interface ResultadoSincronizarExternos {
  iniciadas: RedExterna[];
  modo: ModoExternos;
  errores: Partial<Record<RedExterna, string>>;
}

export interface ResultadoVincularExterno {
  episodioId: string;
  red: RedExterna;
  idRemoto: string;
  url: string | null;
  lecturas: number;
}

const HORA_MS = 3_600_000;
const PATRON_URL = /^https?:\/\/\S+$/i;

/**
 * Identifica un post por lo esencial de su URL: shortcode de Instagram, id numérico de TikTok o,
 * para cualquier otra URL http(s), `origen + ruta` en minúsculas y sin barra final.
 */
export function claveDeUrl(red: RedExterna, url: string | null): string | null {
  const limpia = url?.trim();
  if (!limpia) return null;
  const destino = URL.parse(limpia);
  if (destino === null || (destino.protocol !== "https:" && destino.protocol !== "http:")) {
    return null;
  }
  const ruta = destino.pathname;
  if (red === "instagram") {
    const codigo = /\/(?:reels?|p)\/([\w-]+)/i.exec(ruta)?.[1];
    if (codigo) return codigo;
  } else {
    const id = /\/(?:video|photo)\/(\d+)/i.exec(ruta)?.[1];
    if (id) return id;
  }
  return `${destino.origin}${ruta.replace(/\/+$/, "")}`.toLowerCase();
}

function palabras(texto: string): Set<string> {
  const normal = texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
  return new Set((normal.match(/[\p{L}\p{N}]+/gu) ?? []).filter((palabra) => palabra.length >= 4));
}

/** Coeficiente de Dice entre las palabras de dos textos (0 a 1). */
function similitud(a: string, b: string): number {
  const x = palabras(a);
  const y = palabras(b);
  if (x.size === 0 || y.size === 0) return 0;
  let comunes = 0;
  for (const palabra of x) if (y.has(palabra)) comunes += 1;
  return (2 * comunes) / (x.size + y.size);
}

function coincidePorUrl(red: RedExterna, urlActual: string | null, post: PostExterno): boolean {
  if (urlActual === null || urlActual.trim() === "") return false;
  const clave = claveDeUrl(red, urlActual);
  if (clave !== null && clave === claveDeUrl(red, post.url)) return true;
  return post.platformPostId !== null && urlActual.includes(post.platformPostId);
}

/** Qué post externo parece ser el del episodio en esa red; `null` si no hay base suficiente. */
export function sugerirPost(
  episodio: Episodio,
  red: RedExterna,
  disponibles: readonly PostExterno[],
): SugerenciaExterno | null {
  const publicacion = episodio.redes[red];
  const porUrl = disponibles.find((post) => coincidePorUrl(red, publicacion.url, post));
  if (porUrl) return { postId: porUrl.id, motivo: "url", confianza: "alta" };

  const referencia = Date.parse(fechaEfectiva(episodio, red));
  const candidatos = disponibles.map((post) => {
    const fecha = post.publicadoEn === null ? Number.NaN : Date.parse(post.publicadoEn);
    const diferencia = Math.abs(fecha - referencia) / HORA_MS;
    return {
      post,
      texto: similitud(publicacion.texto, post.texto),
      horas: Number.isFinite(diferencia) ? diferencia : Number.POSITIVE_INFINITY,
    };
  });
  const mejor = (lista: typeof candidatos) =>
    lista.toSorted((a, b) => b.texto - a.texto || a.horas - b.horas)[0];

  const ambos = mejor(candidatos.filter((c) => c.texto >= 0.35 && c.horas <= 72));
  if (ambos) {
    const alta = ambos.texto >= 0.6 && ambos.horas <= 24;
    return {
      postId: ambos.post.id,
      motivo: "fecha_y_texto",
      confianza: alta ? "alta" : "media",
    };
  }
  const soloTexto = mejor(candidatos.filter((c) => c.texto >= 0.5));
  if (soloTexto) return { postId: soloTexto.post.id, motivo: "texto", confianza: "media" };

  const cercanos = candidatos.filter((c) => c.horas <= 24).toSorted((a, b) => a.horas - b.horas);
  const [primero, segundo] = cercanos;
  if (primero && (!segundo || primero.horas * 2 <= segundo.horas)) {
    return { postId: primero.post.id, motivo: "fecha", confianza: "media" };
  }
  return null;
}

/** Enlaza una publicación ya existente en la red (hecha fuera de la app) con el episodio. */
export function vincularExterno(
  episodio: Episodio,
  accion: { red: RedExterna; idRemoto: string; url?: string | null | undefined },
  contexto: { trabajosAbiertos: readonly TrabajoRef[] },
): Episodio | ErrorDominio {
  const { red } = accion;
  const enCurso = contexto.trabajosAbiertos.some(
    (trabajo) =>
      trabajo.red === red && (trabajo.estado === "pendiente" || trabajo.estado === "en_curso"),
  );
  if (enCurso) {
    return new ErrorDominio("bloqueado", `${NOMBRES_RED[red]}: hay una subida en curso.`);
  }
  const publicacion = episodio.redes[red];
  if (publicacion.idRemoto !== null) {
    return new ErrorDominio("bloqueado", "Esa red ya tiene una publicación vinculada.");
  }
  if (publicacion.estado !== "publicado" && publicacion.estado !== "programado") {
    return new ErrorDominio(
      "bloqueado",
      "Solo se vinculan publicaciones ya programadas o publicadas.",
    );
  }
  const idRemoto = accion.idRemoto.trim();
  if (idRemoto === "") return new ErrorDominio("datos_invalidos", "Falta el id de la publicación.");
  const url = accion.url?.trim() || null;
  if (url !== null && !PATRON_URL.test(url)) {
    return new ErrorDominio("datos_invalidos", "La URL debe empezar con http:// o https://.");
  }
  const nueva: Publicacion = {
    ...publicacion,
    estado: "publicado",
    idRemoto,
    url: url ?? publicacion.url,
    ultimoError: null,
    nota: null,
  };
  return { ...episodio, redes: { ...episodio.redes, [red]: nueva } };
}
