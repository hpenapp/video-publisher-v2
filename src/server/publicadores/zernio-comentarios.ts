/**
 * Comentarios de Instagram y TikTok vía la API v2 de Zernio: `GET /inbox/comments/{postId}` (acepta el
 * id del post en Zernio) y `POST /inbox/comments/{postId}` para responder en público (gratis; los
 * mensajes privados cuentan para la cuota y NO se implementan). Las listas pueden retrasarse hasta
 * 10 min. En TikTok la gestión exige la conexión «TikTok for Business»; sin ella Zernio responde 400
 * `PLATFORM_LIMITATION`, que aquí es una limitación explicada, no un error.
 */
import { NOMBRES_RED, type Red } from "../../compartido/redes.ts";
import type {
  ClienteComentarios,
  ComentarioRemoto,
  LecturaComentarios,
} from "../puertos/comentarios.ts";
import { ErrorPublicacion } from "../puertos/publicador.ts";
import {
  cadena,
  credencial,
  type DependenciasAdaptador,
  type Json,
  leerJson,
  objeto,
  sinSecretos,
} from "./comun.ts";
import type { Respuesta } from "./http.ts";

const MAXIMO_COMENTARIOS = 100;
const CUENTA_VIGENTE_MS = 5 * 60_000;
/** Errores `4xx` que no dejan nada creado; el resto puede haber salido y es incierto. */
const INCIERTOS_4XX = new Set([408, 409, 425]);

const esCorrecta = (r: Respuesta) => r.estado >= 200 && r.estado < 300;

function codigoDe(respuesta: Respuesta): string | null {
  const cuerpo = leerJson(respuesta);
  const error = objeto(cuerpo.error);
  return cadena(cuerpo.code) ?? cadena(error.code) ?? cadena(cuerpo.error);
}

const MENSAJE_LIMITACION: Partial<Record<Red, string>> = {
  tiktok:
    "TikTok solo entrega y deja responder comentarios si la cuenta se conectó en Zernio con «TikTok for Business». Reconéctala así en zernio.com.",
};

export function crearComentariosZernio(deps: DependenciasAdaptador): ClienteComentarios {
  const { lector, cliente, destinos } = deps;
  const cuentas = new Map<Red, { id: string; hasta: number }>();

  async function api(
    secretos: string[],
    metodo: "GET" | "POST",
    ruta: string,
    opciones: { cuerpo?: Json; clave?: string; senal?: AbortSignal } = {},
  ): Promise<Respuesta> {
    const llave = credencial(lector, "ZERNIO_API_KEY", secretos);
    secretos.push(llave);
    return cliente.pedir(metodo, `${destinos.zernio}${ruta}`, {
      cabeceras: {
        Authorization: `Bearer ${llave}`,
        Accept: "application/json",
        ...(opciones.cuerpo ? { "Content-Type": "application/json" } : {}),
        ...(opciones.clave ? { "Idempotency-Key": opciones.clave } : {}),
      },
      ...(opciones.cuerpo ? { cuerpo: { texto: JSON.stringify(opciones.cuerpo) } } : {}),
      ...(opciones.senal ? { senal: opciones.senal } : {}),
    });
  }

  /** Id de la cuenta conectada; `null` si falta o necesita reconectarse. */
  async function cuentaDe(red: Red, secretos: string[], senal?: AbortSignal) {
    const guardada = cuentas.get(red);
    if (guardada && Date.now() < guardada.hasta) return { id: guardada.id };
    const respuesta = await api(secretos, "GET", "/accounts", senal ? { senal } : {});
    if (respuesta.estado === 401 || respuesta.estado === 403 || respuesta.estado === 402) {
      return { problema: "Zernio no aceptó la clave o el plan no permite leer cuentas." };
    }
    if (!esCorrecta(respuesta))
      throw new Error(`Zernio respondió ${respuesta.estado} al listar las cuentas.`);
    const lista = leerJson(respuesta).data;
    const cuenta = (Array.isArray(lista) ? lista : []).map(objeto).find((c) => c.platform === red);
    const id = cadena(cuenta?.id);
    if (!cuenta || id === null) {
      return { problema: `Falta conectar ${NOMBRES_RED[red]} en Zernio.` };
    }
    if (cuenta.needsReconnection === true) {
      return { problema: `La cuenta de ${NOMBRES_RED[red]} en Zernio necesita reconectarse.` };
    }
    cuentas.set(red, { id, hasta: Date.now() + CUENTA_VIGENTE_MS });
    return { id };
  }

  async function protegido<T>(accion: (secretos: string[]) => Promise<T>): Promise<T> {
    const secretos: string[] = [];
    try {
      return await accion(secretos);
    } catch (error) {
      if (error instanceof ErrorPublicacion) {
        throw new ErrorPublicacion(
          error.tipo,
          sinSecretos(error.message, secretos),
          error.idRemoto,
        );
      }
      throw new Error(
        sinSecretos(error instanceof Error ? error.message : String(error), secretos),
      );
    }
  }

  function aComentario(bruto: Json): ComentarioRemoto | null {
    const id = cadena(bruto.id);
    const texto = cadena(bruto.message);
    const autor = objeto(bruto.from);
    if (id === null || texto === null || autor.isOwner === true) return null;
    const propias = (Array.isArray(bruto.replies) ? bruto.replies : [])
      .map(objeto)
      .filter((r) => objeto(r.from).isOwner === true);
    const ultima = propias.at(-1);
    return {
      id,
      texto,
      autor: cadena(autor.username) ?? cadena(autor.name) ?? "Alguien",
      creadoEn: cadena(bruto.createdTime) ?? new Date(0).toISOString(),
      respondidoEn: ultima ? (cadena(ultima.createdTime) ?? new Date(0).toISOString()) : null,
      respuesta: ultima ? cadena(ultima.message) : null,
    };
  }

  return {
    disponible: () => lector.leer("ZERNIO_API_KEY") !== undefined,

    leer: ({ red, postRemoto }, senal) =>
      protegido(async (secretos): Promise<LecturaComentarios> => {
        const cuenta = await cuentaDe(red, secretos, senal);
        if ("problema" in cuenta) return { estado: "sin_permiso", mensaje: cuenta.problema ?? "" };
        const consulta = new URLSearchParams({
          accountId: cuenta.id,
          limit: String(MAXIMO_COMENTARIOS),
        });
        const respuesta = await api(
          secretos,
          "GET",
          `/inbox/comments/${encodeURIComponent(postRemoto)}?${consulta}`,
          senal ? { senal } : {},
        );
        if (respuesta.estado === 400 && codigoDe(respuesta) === "PLATFORM_LIMITATION") {
          return {
            estado: "limitacion",
            mensaje:
              MENSAJE_LIMITACION[red] ??
              `${NOMBRES_RED[red]} no permite gestionar comentarios con esta conexión.`,
          };
        }
        if ([401, 402, 403].includes(respuesta.estado)) {
          return {
            estado: "sin_permiso",
            mensaje: `Zernio no dejó leer los comentarios de ${NOMBRES_RED[red]} (${respuesta.estado}): revisa ZERNIO_API_KEY, tu plan o reconecta la cuenta.`,
          };
        }
        // Un post que Zernio ya no conoce no tiene comentarios que mostrar.
        if (respuesta.estado === 404) return { estado: "ok", comentarios: [] };
        if (!esCorrecta(respuesta)) {
          throw new Error(
            `Zernio respondió ${respuesta.estado} al leer los comentarios de ${NOMBRES_RED[red]}.`,
          );
        }
        const lista = leerJson(respuesta).comments;
        const comentarios = (Array.isArray(lista) ? lista : [])
          .map((c) => aComentario(objeto(c)))
          .filter((c): c is ComentarioRemoto => c !== null);
        return { estado: "ok", comentarios };
      }),

    responder: ({ red, postRemoto, comentarioId, texto, clave }, senal) =>
      protegido(async (secretos) => {
        const cuenta = await cuentaDe(red, secretos, senal).catch((error: Error) => {
          // Antes de enviar nada: seguro.
          throw new ErrorPublicacion("seguro", error.message);
        });
        if ("problema" in cuenta) throw new ErrorPublicacion("seguro", cuenta.problema ?? "");
        let respuesta: Respuesta;
        try {
          respuesta = await api(
            secretos,
            "POST",
            `/inbox/comments/${encodeURIComponent(postRemoto)}`,
            {
              cuerpo: { accountId: cuenta.id, commentId: comentarioId, message: texto },
              clave,
              ...(senal ? { senal } : {}),
            },
          );
        } catch (error) {
          // Pudo salir antes de caerse la conexión.
          throw new ErrorPublicacion(
            "incierto",
            `No se pudo confirmar la respuesta en ${NOMBRES_RED[red]}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
        if (respuesta.estado === 400 && codigoDe(respuesta) === "PLATFORM_LIMITATION") {
          throw new ErrorPublicacion(
            "seguro",
            MENSAJE_LIMITACION[red] ??
              `${NOMBRES_RED[red]} no permite responder con esta conexión.`,
          );
        }
        if (!esCorrecta(respuesta)) {
          const definitivo =
            respuesta.estado >= 400 &&
            respuesta.estado < 500 &&
            !INCIERTOS_4XX.has(respuesta.estado);
          throw new ErrorPublicacion(
            definitivo ? "seguro" : "incierto",
            `Zernio respondió ${respuesta.estado} al responder en ${NOMBRES_RED[red]}${definitivo ? "" : ": revisa la red antes de reintentar"}.`,
          );
        }
        const datos = leerJson(respuesta);
        return { idRespuesta: cadena(objeto(datos.data).commentId) ?? cadena(datos.commentId) };
      }),
  };
}
