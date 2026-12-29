/** Puerto de lectura y respuesta de comentarios en las redes (hoy, vía Zernio). */
import type { Red } from "../../compartido/redes.ts";

export interface ComentarioRemoto {
  /** Id del comentario en la plataforma. */
  id: string;
  autor: string;
  /** Texto de un tercero: nunca se interpreta como HTML. */
  texto: string;
  creadoEn: string;
  /** Si la cuenta propia ya lo respondió (también desde fuera de esta app). */
  respondidoEn: string | null;
  respuesta: string | null;
}

export type LecturaComentarios =
  | { estado: "ok"; comentarios: ComentarioRemoto[] }
  /** La conexión de la cuenta no permite gestionar comentarios (TikTok sin «TikTok for Business»). */
  | { estado: "limitacion"; mensaje: string }
  | { estado: "sin_permiso"; mensaje: string };

export interface ClienteComentarios {
  /** `false` si falta la clave: el sondeo ni lo intenta. */
  disponible(): boolean;
  /** Lanza `Error` ante fallos pasajeros (ya sin secretos). */
  leer(entrada: { red: Red; postRemoto: string }, senal?: AbortSignal): Promise<LecturaComentarios>;
  /** Respuesta PÚBLICA bajo un comentario. Lanza `ErrorPublicacion` (`seguro` o `incierto`). */
  responder(
    entrada: { red: Red; postRemoto: string; comentarioId: string; texto: string; clave: string },
    senal?: AbortSignal,
  ): Promise<{ idRespuesta: string | null }>;
}
