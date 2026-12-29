/** Comentarios de terceros en las publicaciones (bandeja de la fase 6b). Tipos compartidos. */
import type { Red } from "./redes.ts";

export interface Comentario {
  /** `red:idRemotoDelComentario`; evita duplicados. */
  id: string;
  episodioId: string;
  red: Red;
  /** Id del post en Zernio (el mismo que `idRemoto` de la publicación). */
  postRemoto: string;
  autor: string;
  /** Texto de un tercero: nunca se pinta como HTML. */
  texto: string;
  publicadoEn: string;
  vistoEn: string;
  leido: boolean;
  respondidoEn: string | null;
  respuesta: string | null;
}

export type EstadoComentariosRed =
  | { red: Red; estado: "ok"; mensaje: null; intentadoEn: string }
  /** TikTok sin la conexión «TikTok for Business». */
  | { red: Red; estado: "limitacion"; mensaje: string; intentadoEn: string }
  | { red: Red; estado: "sin_permiso" | "error"; mensaje: string; intentadoEn: string };

export interface FiltroComentarios {
  episodioId?: string | undefined;
  red?: Red | undefined;
  /** Solo los que no tienen respuesta. */
  sinResponder?: boolean | undefined;
}

export interface BandejaComentarios {
  comentarios: Comentario[];
  estados: EstadoComentariosRed[];
  noLeidos: number;
  sinResponder: number;
}
