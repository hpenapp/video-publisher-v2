/**
 * Cliente HTTP de las plataformas (plan §7.6 y F4). Usa `node:http(s)` y no `fetch`: las subidas
 * necesitan `Content-Length` con el archivo en stream. No sigue redirecciones y nunca pone una
 * URL en sus mensajes, porque las de subida son credenciales.
 */
import http, { type IncomingHttpHeaders } from "node:http";
import https from "node:https";
import { pipeline, type Readable, Transform } from "node:stream";

export interface Destinos {
  oauthGoogle: string;
  apiGoogle: string;
  graph: string;
  subidaMeta: string;
  tiktok: string;
  /** API v2 de Zernio, con su prefijo. */
  zernio: string;
  /** Solo en pruebas: orígenes locales que se admiten sin HTTPS y como destino de subida. */
  origenesDePrueba: readonly string[];
}

export const DESTINOS: Destinos = {
  oauthGoogle: "https://oauth2.googleapis.com",
  apiGoogle: "https://www.googleapis.com",
  graph: "https://graph.facebook.com",
  subidaMeta: "https://rupload.facebook.com",
  tiktok: "https://open.tiktokapis.com",
  zernio: "https://api.zernio.com/v2",
  origenesDePrueba: [],
};

export interface Tiempos {
  /** Sin que se mueva ningún byte. */
  inactividadMs: number;
  /** Esperando la respuesta cuando ya se envió el archivo. */
  respuestaMs: number;
}

export const TIEMPOS: Tiempos = { inactividadMs: 60_000, respuestaMs: 600_000 };
export const MAXIMO_RESPUESTA = 1024 * 1024;

export class ErrorHttp extends Error {
  constructor(mensaje: string) {
    super(mensaje);
    this.name = "ErrorHttp";
  }
}

export interface Respuesta {
  estado: number;
  cabeceras: IncomingHttpHeaders;
  texto: string;
}

export type Cuerpo =
  | { texto: string }
  | { flujo: () => Readable; tamano: number; progreso?: (enviados: number) => void };

export interface Opciones {
  cabeceras?: Record<string, string>;
  cuerpo?: Cuerpo;
  senal?: AbortSignal | undefined;
}

export interface ClienteHttp {
  /** Resuelve con cualquier estado HTTP; rechaza si no hubo respuesta completa. */
  pedir(
    metodo: "GET" | "POST" | "PUT" | "DELETE",
    url: string | URL,
    opciones?: Opciones,
  ): Promise<Respuesta>;
  /** Comprueba una URL de subida recibida de la plataforma ANTES de mandarle nada. */
  validarSubida(url: unknown, dominio: string): URL;
}

export function crearClienteHttp(
  origenesDePrueba: readonly string[] = [],
  tiempos: Tiempos = TIEMPOS,
): ClienteHttp {
  const dePrueba = new Set(origenesDePrueba);

  return {
    validarSubida(url, dominio) {
      const destino = typeof url === "string" ? URL.parse(url) : null;
      const valido =
        destino !== null &&
        (dePrueba.has(destino.origin) ||
          (destino.protocol === "https:" &&
            destino.username === "" &&
            destino.password === "" &&
            destino.port === "" &&
            destino.hostname.endsWith(`.${dominio}`)));
      if (!valido) {
        throw new ErrorHttp(`La dirección de subida no es de ${dominio}: no se envió nada.`);
      }
      return destino;
    },

    pedir(metodo, url, { cabeceras = {}, cuerpo, senal } = {}) {
      return new Promise<Respuesta>((resolver, rechazar) => {
        const destino = new URL(url);
        if (destino.protocol !== "https:" && !dePrueba.has(destino.origin)) {
          rechazar(new ErrorHttp("Solo se permite HTTPS."));
          return;
        }
        const longitud =
          cuerpo === undefined
            ? undefined
            : "texto" in cuerpo
              ? Buffer.byteLength(cuerpo.texto)
              : cuerpo.tamano;
        const modulo = destino.protocol === "https:" ? https : http;
        const peticion = modulo.request(destino, {
          method: metodo,
          // Conexión nueva cada vez: un socket reutilizado y ya cerrado daría un fallo ambiguo.
          agent: false,
          headers: {
            ...cabeceras,
            ...(longitud === undefined ? {} : { "Content-Length": String(longitud) }),
          },
          ...(senal ? { signal: senal } : {}),
        });

        let terminado = false;
        let respondido = false;
        let espera: NodeJS.Timeout | undefined;
        const fallar = (mensaje: string) => {
          if (terminado) return;
          terminado = true;
          clearTimeout(espera);
          peticion.destroy();
          rechazar(new ErrorHttp(mensaje));
        };
        const vigilar = (milisegundos: number) => {
          clearTimeout(espera);
          if (terminado) return;
          espera = setTimeout(() => fallar(`${destino.host} dejó de responder.`), milisegundos);
        };
        const sinRespuesta = (error: NodeJS.ErrnoException) =>
          fallar(`Sin respuesta de ${destino.host} (${error.code ?? error.name}).`);

        peticion.on("error", sinRespuesta);
        peticion.on("response", (respuesta) => {
          respondido = true;
          vigilar(tiempos.inactividadMs);
          const trozos: Buffer[] = [];
          let recibidos = 0;
          respuesta.on("data", (trozo: Buffer) => {
            recibidos += trozo.length;
            if (recibidos > MAXIMO_RESPUESTA) {
              fallar(`${destino.host} envió una respuesta demasiado grande.`);
              return;
            }
            trozos.push(trozo);
            vigilar(tiempos.inactividadMs);
          });
          respuesta.on("error", sinRespuesta);
          respuesta.on("close", () => {
            if (!respuesta.complete) fallar(`${destino.host} cortó la respuesta.`);
          });
          respuesta.on("end", () => {
            if (terminado || !respuesta.complete) return;
            terminado = true;
            clearTimeout(espera);
            peticion.destroy();
            resolver({
              estado: respuesta.statusCode ?? 0,
              cabeceras: respuesta.headers,
              texto: Buffer.concat(trozos).toString("utf8"),
            });
          });
        });

        vigilar(tiempos.inactividadMs);
        if (cuerpo === undefined) {
          peticion.end();
          return;
        }
        if ("texto" in cuerpo) {
          peticion.end(cuerpo.texto);
          return;
        }

        const { tamano, progreso } = cuerpo;
        let enviados = 0;
        const cambio = () => new ErrorHttp("El archivo cambió de tamaño mientras se subía.");
        const contador = new Transform({
          transform(trozo: Buffer, _codificacion, listo) {
            enviados += trozo.length;
            if (enviados > tamano) {
              listo(cambio());
              return;
            }
            vigilar(tiempos.inactividadMs);
            progreso?.(enviados);
            listo(null, trozo);
          },
          flush(listo) {
            listo(enviados === tamano ? null : cambio());
          },
        });
        peticion.on("finish", () => {
          if (!respondido) vigilar(tiempos.respuestaMs);
        });
        pipeline(cuerpo.flujo(), contador, peticion, (error) => {
          // Si ya hay respuesta, manda ella (p. ej. un 401 antes de leer todo el archivo).
          if (!error || respondido) return;
          if (error instanceof ErrorHttp) fallar(error.message);
          else sinRespuesta(error);
        });
      });
    },
  };
}
