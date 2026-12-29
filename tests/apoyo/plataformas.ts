/**
 * Plataformas falsas en `127.0.0.1`: graban cada petición y responden según un guion.
 * Cada petición se identifica por un «paso» (`youtube:subida`, `tiktok:trozo`…).
 */
import { once } from "node:events";
import http, { type IncomingHttpHeaders } from "node:http";
import type { AddressInfo } from "node:net";
import type { Destinos } from "../../src/server/publicadores/http.ts";

export interface PeticionGrabada {
  paso: string;
  metodo: string;
  ruta: string;
  cabeceras: IncomingHttpHeaders;
  cuerpo: Buffer;
}

export type Accion =
  | "4xx"
  | "401"
  | "5xx"
  | "cortar"
  | "colgar"
  | { estado?: number; cuerpo?: unknown; cabeceras?: Record<string, string> };

/** Credenciales inventadas: si alguna aparece en un mensaje, hay una fuga. */
export const SECRETOS = {
  YOUTUBE_CLIENT_ID: "id-cliente-youtube-falso",
  YOUTUBE_CLIENT_SECRET: "secreto-cliente-youtube-falso",
  YOUTUBE_REFRESH_TOKEN: "refresco-youtube-falso",
  META_PAGE_ID: "pagina-123456",
  META_IG_USER_ID: "usuario-ig-654321",
  META_PAGE_ACCESS_TOKEN: "token-pagina-meta-falso",
  TIKTOK_CLIENT_KEY: "clave-cliente-tiktok-falsa",
  TIKTOK_CLIENT_SECRET: "secreto-cliente-tiktok-falso",
  TIKTOK_REFRESH_TOKEN: "refresco-tiktok-falso",
};

export const TOKEN_YOUTUBE = "acceso-youtube-temporal-9";
export const TOKEN_TIKTOK = "acceso-tiktok-temporal-9";
export const FIRMA_SUBIDA = "firma-de-subida-secreta";
/** Clave de Zernio inventada; no está en `SECRETOS` para que esas pruebas sigan usando la vía directa. */
export const CLAVE_ZERNIO = "zernio-clave-api-falsa-4242";

export async function crearPlataforma() {
  const peticiones: PeticionGrabada[] = [];
  const guion = new Map<string, Accion[]>();
  let origen = "";

  function pasoDe(metodo: string, ruta: string, cuerpo: Buffer): string {
    const camino = ruta.split("?")[0] ?? "";
    if (camino === "/token") return "youtube:token";
    if (metodo === "GET" && camino === "/youtube/v3/videos") {
      return ruta.includes("part=status") ? "youtube:estado" : "youtube:estadisticas";
    }
    if (metodo === "GET" && ruta.includes("fields=views")) return "facebook:metricas";
    if (camino === "/v2/metrics/posts") {
      return ruta.includes("groupBy") ? "zernio:mejores-horas" : "zernio:metricas";
    }
    if (camino === "/v2/accounts") return "zernio:cuentas";
    if (/^\/v2\/accounts\/[^/]+\/external-posts\/syncs$/.test(camino))
      return "zernio:externos-sync";
    if (/^\/v2\/accounts\/[^/]+\/external-posts$/.test(camino)) return "zernio:externos";
    if (camino.startsWith("/v2/inbox/comments/")) {
      return metodo === "POST" ? "zernio:responder" : "zernio:comentarios";
    }
    if (camino === "/v2/media/uploads") return "zernio:preparar";
    if (camino.startsWith("/v2/media/uploads/") && camino.endsWith("/complete")) {
      return "zernio:completar";
    }
    if (camino === "/subida/zernio") return "zernio:subida";
    if (camino === "/v2/posts") return "zernio:crear";
    if (camino.startsWith("/v2/posts/")) {
      return metodo === "DELETE" ? "zernio:borrar" : "zernio:estado";
    }
    if (camino === "/upload/youtube/v3/videos") return "youtube:inicio";
    if (camino === "/subida/youtube") return "youtube:subida";
    if (camino === "/subida/facebook") return "facebook:subida";
    if (camino === "/subida/instagram" || camino.startsWith("/ig-api-upload/")) {
      return "instagram:subida";
    }
    if (camino === "/subida/tiktok") return "tiktok:trozo";
    if (camino === "/v2/oauth/token/") return "tiktok:token";
    if (camino === "/v2/post/publish/inbox/video/init/") return "tiktok:inicio";
    if (camino.endsWith("/video_reels")) {
      return cuerpo.includes("upload_phase=start") ? "facebook:inicio" : "facebook:finish";
    }
    if (camino.endsWith("/media_publish")) return "instagram:publicar";
    if (camino.endsWith("/media")) return "instagram:inicio";
    if (ruta.endsWith("?fields=status_code")) return "instagram:estado";
    if (ruta.endsWith("?fields=permalink")) return "instagram:enlace";
    if (ruta.endsWith("?fields=id")) return "meta:comprobar";
    return `desconocido:${metodo}`;
  }

  function exito(paso: string): { estado?: number; cuerpo?: unknown; cabeceras?: object } {
    const subida = (red: string) => `${origen}/subida/${red}?upload_id=${FIRMA_SUBIDA}`;
    switch (paso) {
      case "youtube:token":
        return { cuerpo: { access_token: TOKEN_YOUTUBE } };
      case "youtube:inicio":
        return { cabeceras: { Location: subida("youtube") } };
      case "youtube:subida":
        return { cuerpo: { id: "yt-123", status: { publishAt: "2030-01-19T21:00:00Z" } } };
      case "facebook:inicio":
        return { cuerpo: { video_id: "fb-video-1", upload_url: subida("facebook") } };
      case "instagram:inicio":
        return { cuerpo: { id: "ig-contenedor-1", uri: subida("instagram") } };
      case "instagram:estado":
        return { cuerpo: { status_code: "FINISHED" } };
      case "instagram:publicar":
        return { cuerpo: { id: "ig-media-1" } };
      case "instagram:enlace":
        return { cuerpo: { permalink: "https://www.instagram.com/reel/abc/" } };
      case "meta:comprobar":
        return { cuerpo: { id: "1" } };
      case "tiktok:token":
        return { cuerpo: { access_token: TOKEN_TIKTOK } };
      case "tiktok:inicio":
        return {
          cuerpo: {
            data: { publish_id: "tt-publicacion-1", upload_url: subida("tiktok") },
            error: { code: "ok" },
          },
        };
      case "tiktok:trozo":
        return { estado: 201 };
      case "youtube:estado":
        return {
          cuerpo: {
            items: [
              { id: "yt-123", status: { uploadStatus: "processed", privacyStatus: "public" } },
            ],
          },
        };
      case "youtube:estadisticas":
        return {
          cuerpo: {
            items: [{ statistics: { viewCount: "1500", likeCount: "90", commentCount: "7" } }],
          },
        };
      case "facebook:metricas":
        return {
          cuerpo: {
            views: 800,
            likes: { summary: { total_count: 33 } },
            comments: { summary: { total_count: 4 } },
          },
        };
      case "zernio:metricas":
        return {
          cuerpo: {
            data: [
              {
                platform: "instagram",
                syncStatus: "synced",
                metrics: {
                  views: 1200,
                  reach: 900,
                  impressions: 1500,
                  likes: 80,
                  comments: 6,
                  shares: 9,
                  saves: 12,
                },
              },
            ],
            meta: { missingIds: [] },
          },
        };
      case "zernio:mejores-horas":
        return {
          cuerpo: {
            data: [
              { dayOfWeek: 2, hour: 1, postCount: 3, metrics: { engagement: 90 } },
              { dayOfWeek: 1, hour: 14, postCount: 2, metrics: { engagement: 10 } },
            ],
          },
        };
      case "zernio:comentarios":
        return {
          cuerpo: {
            status: "success",
            comments: [
              {
                id: "c-1",
                message: "¡Qué buen video! <img src=x onerror=alert(1)>",
                createdTime: "2030-01-10T10:00:00Z",
                from: { id: "u1", name: "Ana", username: "ana_fan", isOwner: false },
                replies: [],
              },
              {
                id: "c-2",
                message: "Gracias por compartirlo",
                createdTime: "2030-01-10T11:00:00Z",
                from: { id: "u2", name: "Beto", isOwner: false },
                replies: [
                  {
                    id: "r-1",
                    message: "¡De nada!",
                    createdTime: "2030-01-10T12:00:00Z",
                    from: { id: "yo", name: "Yo", isOwner: true },
                  },
                ],
              },
              {
                id: "c-propio",
                message: "Mi propio comentario",
                createdTime: "2030-01-10T09:00:00Z",
                from: { id: "yo", name: "Yo", isOwner: true },
                replies: [],
              },
            ],
          },
        };
      case "zernio:responder":
        return {
          estado: 201,
          cuerpo: { success: true, data: { commentId: "r-nuevo", isReply: true } },
        };
      case "zernio:cuentas":
        return {
          cuerpo: {
            data: [
              { id: "cuenta-ig", platform: "instagram", username: "ig_falso", status: "active" },
              { id: "cuenta-tt", platform: "tiktok", username: "tt_falso", status: "active" },
            ],
          },
        };
      case "zernio:externos":
        return {
          cuerpo: {
            data: [
              {
                id: "ext-1",
                platform: "instagram",
                platformPostId: "17900000000000001",
                platformPostUrl: "https://www.instagram.com/reel/ABC123/",
                content: "Episodio de ejemplo publicado desde el teléfono",
                publishedAt: "2030-01-19T21:00:00.000Z",
                mediaType: "video",
                thumbnailUrl: `${origen}/miniaturas/ext-1.jpg`,
              },
            ],
            pagination: { hasMore: false, nextCursor: null },
          },
        };
      case "zernio:externos-sync":
        return { estado: 202, cuerpo: { success: true, status: "queued" } };
      case "zernio:preparar":
        return {
          estado: 201,
          cuerpo: {
            id: "subida-1",
            uploadUrl: subida("zernio"),
            url: `${origen}/medios/subida-1.mp4`,
          },
        };
      case "zernio:subida":
        return { estado: 200 };
      case "zernio:completar":
        return { cuerpo: { url: `${origen}/medios/subida-1.mp4` } };
      case "zernio:crear":
        return { estado: 201, cuerpo: { id: "post-zernio-1", status: "scheduled" } };
      case "zernio:estado":
        return {
          cuerpo: {
            id: "post-zernio-1",
            status: "scheduled",
            platforms: [{ platform: "instagram", status: "pending" }],
          },
        };
      case "zernio:borrar":
        return { cuerpo: { success: true } };
      default:
        return { cuerpo: { success: true } };
    }
  }

  /** Cabeceras y formularios que ha recibido la red de ese paso. */
  function recibido(paso: string): string {
    const red = paso.split(":")[0];
    return peticiones
      .filter((p) => p.paso.split(":")[0] === red)
      .flatMap((p) => [
        p.cabeceras.authorization ?? "",
        p.cabeceras["content-type"] === "application/x-www-form-urlencoded" ? String(p.cuerpo) : "",
      ])
      .join(" ");
  }

  const servidor = http.createServer((peticion, respuesta) => {
    const trozos: Buffer[] = [];
    peticion.on("data", (trozo: Buffer) => trozos.push(trozo));
    peticion.on("error", () => {});
    peticion.on("end", () => {
      const cuerpo = Buffer.concat(trozos);
      const ruta = peticion.url ?? "";
      const metodo = peticion.method ?? "";
      const paso = pasoDe(metodo, ruta, cuerpo);
      peticiones.push({ paso, metodo, ruta, cabeceras: peticion.headers, cuerpo });

      const cola = guion.get(paso);
      const accion = cola && cola.length > 1 ? cola.shift() : cola?.[0];
      if (accion === "cortar") {
        peticion.socket.destroy();
        return;
      }
      if (accion === "colgar") return;
      const dada =
        typeof accion === "string"
          ? {
              estado: accion === "5xx" ? 503 : accion === "401" ? 401 : 400,
              // El error repite a propósito lo que esa red recibió: no debe llegar a un mensaje.
              cuerpo: { error: { message: `rechazado ${recibido(paso)} ${origen}${ruta}` } },
            }
          : (accion ?? exito(paso));
      respuesta.writeHead(dada.estado ?? 200, {
        "Content-Type": "application/json",
        ...(dada.cabeceras as Record<string, string> | undefined),
      });
      respuesta.end(
        typeof dada.cuerpo === "string" ? dada.cuerpo : JSON.stringify(dada.cuerpo ?? {}),
      );
    });
  });
  servidor.listen(0, "127.0.0.1");
  await once(servidor, "listening");
  origen = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;

  const destinos: Destinos = {
    oauthGoogle: origen,
    apiGoogle: origen,
    graph: origen,
    subidaMeta: origen,
    tiktok: origen,
    zernio: `${origen}/v2`,
    origenesDePrueba: [origen],
  };

  return {
    origen,
    destinos,
    peticiones,
    /** Con varias acciones, se consumen en orden y la última se repite. */
    cuando: (paso: string, ...acciones: Accion[]) => guion.set(paso, acciones),
    pasos: () => peticiones.map((p) => p.paso),
    de: (paso: string) => peticiones.filter((p) => p.paso === paso),
    async cerrar() {
      servidor.closeAllConnections();
      servidor.close();
      await once(servidor, "close");
    },
  };
}

export type Plataforma = Awaited<ReturnType<typeof crearPlataforma>>;
