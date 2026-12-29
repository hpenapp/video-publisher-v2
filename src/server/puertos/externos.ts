/** Puerto de lectura de publicaciones externas de Instagram y TikTok (hoy, vía Zernio). */
import type { PostExterno, RedExterna } from "../../compartido/externos.ts";

export interface ClienteExternos {
  /** `false` si falta la clave: ni se intenta. */
  disponible(): boolean;
  /** Posts de la cuenta conectada; `[]` si no hay cuenta. Lanza `Error` ya sin secretos. */
  listar(red: RedExterna, senal?: AbortSignal): Promise<PostExterno[]>;
  /** Pide a Zernio que vuelva a importar los posts; `false` si no hay cuenta conectada. */
  sincronizar(red: RedExterna, senal?: AbortSignal): Promise<boolean>;
}
