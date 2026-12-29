/**
 * Instagram y TikTok mediante la API v2 de Zernio: subida del archivo, post programado y consulta
 * de estado por sondeo (no hay webhooks: la app es local). Solo se usa si existe `ZERNIO_API_KEY`.
 * La clave y las URL de subida son secretos: nunca salen en mensajes, simulaciones ni logs.
 */
import { textoCompleto } from "../../compartido/contadores.ts";
import { fechaEfectiva } from "../../compartido/estados.ts";
import { ZONA } from "../../compartido/fechas.ts";
import { NOMBRES_RED, type Red } from "../../compartido/redes.ts";
import type { Episodio } from "../../compartido/tipos.ts";
import type {
  Comprobacion,
  ContextoPublicacion,
  EstadoRemoto,
  Publicador,
  Simulacion,
} from "../puertos/publicador.ts";
import { ErrorPublicacion } from "../puertos/publicador.ts";
import {
  cadena,
  credencial,
  type DependenciasAdaptador,
  type Json,
  leerJson,
  objeto,
  publicarClasificado,
  simulacion,
  sinSecretos,
} from "./comun.ts";
import type { Respuesta } from "./http.ts";

export type RedZernio = Extract<Red, "instagram" | "tiktok">;
export const REDES_ZERNIO: readonly RedZernio[] = ["instagram", "tiktok"];

const NOTA_PROGRAMADO = "Programado en Zernio: se publica solo, aunque esta PC esté apagada.";
const PATRON_URL = /^https?:\/\/\S+$/i;
/** Errores `4xx` que no dejan nada creado y, por tanto, son un fallo definitivo. */
const INCIERTOS_4XX = new Set([408, 409, 425]);

export function opcionesPlataforma(episodio: Episodio, red: RedZernio): Json {
  return red === "instagram"
    ? { shareToFeed: true, isAiGenerated: episodio.aiDisclosure }
    : { commercialContentType: "none", videoMadeWithAi: episodio.aiDisclosure };
}

/** La fecha del episodio ya está en CDMX (`-06:00`): Zernio la recibe sin desfase y con la zona. */
export function fechaLocal(episodio: Episodio, red: Red): string {
  return fechaEfectiva(episodio, red).slice(0, 19);
}

export function cuerpoPost(
  episodio: Episodio,
  red: RedZernio,
  cuenta: string,
  url: string,
  inmediato: boolean,
): Json {
  const { texto, hashtags } = episodio.redes[red];
  return {
    content: textoCompleto(red, texto, hashtags),
    mediaItems: [{ type: "video", url }],
    platforms: [
      { platform: red, accountId: cuenta, platformOptions: opcionesPlataforma(episodio, red) },
    ],
    ...(inmediato
      ? { publishNow: true }
      : { scheduledFor: fechaLocal(episodio, red), timezone: ZONA }),
  };
}

export function simularZernio(
  episodio: Episodio,
  red: RedZernio,
  ahora: Date,
  faltan: readonly string[],
  destino = "https://api.zernio.com/v2",
): Simulacion {
  return simulacion(episodio, red, ahora, faltan, {
    programa: true,
    payload: {
      pasos: [
        `GET ${destino}/accounts (busca la cuenta de ${NOMBRES_RED[red]})`,
        `POST ${destino}/media/uploads, PUT del archivo y POST …/complete`,
        `POST ${destino}/posts (programado; Authorization: Bearer {ZERNIO_API_KEY})`,
        `GET ${destino}/posts/{id} cada cierto tiempo hasta publicado o error`,
      ],
      cuerpo: cuerpoPost(episodio, red, "{accountId}", "{url del archivo subido}", false),
    },
    pendientes:
      red === "instagram"
        ? [
            "Instagram no tiene casilla «para niños»: revisa comentarios y mensajes.",
            "La portada no se envía por API.",
          ]
        : [
            "TikTok Business publica solo en público: revisa quién puede comentar.",
            "La portada no se envía por API.",
          ],
  });
}

function mensajeDeApi(red: string, paso: string, respuesta: Respuesta): string {
  const cuerpo = leerJson(respuesta);
  const codigo = cadena(cuerpo.code) ?? cadena(objeto(cuerpo.error).code);
  const texto = cadena(cuerpo.message) ?? cadena(objeto(cuerpo.error).message) ?? "";
  if (respuesta.estado === 402 || codigo === "workspace_billing_required") {
    return `Zernio rechazó ${paso} por el plan o la facturación (${codigo ?? 402}): revisa tu cuenta en zernio.com.`;
  }
  if (respuesta.estado === 401 || respuesta.estado === 403) {
    return `Zernio no aceptó la clave al ${paso} (${respuesta.estado}): revisa ZERNIO_API_KEY.`;
  }
  if (codigo === "too_small" || codigo === "media_empty_or_corrupt") {
    return `Zernio rechazó el video de ${red} (${codigo}): es demasiado pequeño o está dañado.`;
  }
  return `Zernio respondió ${respuesta.estado} al ${paso}${codigo ? ` (${codigo})` : ""}${texto ? `: ${texto}` : "."}`;
}

const esCorrecta = (respuesta: Respuesta) => respuesta.estado >= 200 && respuesta.estado < 300;

interface Cuenta {
  id: string;
  username: string | null;
}

export function crearZernio(red: RedZernio, deps: DependenciasAdaptador): Publicador {
  const { lector, cliente, destinos } = deps;
  const base = destinos.zernio;
  const nombre = NOMBRES_RED[red];
  const faltantes = () => (lector.leer("ZERNIO_API_KEY") === undefined ? ["ZERNIO_API_KEY"] : []);

  /** La clave del episodio y red con el ciclo: tras restablecer (y borrar el post) cambia. */
  const claveDe = (episodio: Episodio) =>
    `${episodio.redes[red].idempotencyKey}:c${episodio.redes[red].ciclo}`;

  /** Una petición a la API. Toda escritura lleva `Idempotency-Key`. */
  async function api(
    secretos: string[],
    metodo: "GET" | "POST" | "DELETE",
    ruta: string,
    opciones: { cuerpo?: Json; clave?: string; senal?: AbortSignal } = {},
  ): Promise<Respuesta> {
    const llave = credencial(lector, "ZERNIO_API_KEY", secretos);
    secretos.push(llave);
    return cliente.pedir(metodo, `${base}${ruta}`, {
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

  /** Cuenta de esta red; si falta o pide reconectar, el mensaje sale en Conexiones y al subir. */
  async function buscarCuenta(secretos: string[], senal?: AbortSignal): Promise<Cuenta> {
    const respuesta = await api(secretos, "GET", "/accounts", senal ? { senal } : {});
    if (!esCorrecta(respuesta))
      throw new Error(mensajeDeApi(nombre, "listar las cuentas", respuesta));
    const lista = leerJson(respuesta).data;
    const cuentas = (Array.isArray(lista) ? lista : []).map(objeto);
    const cuenta = cuentas.find((c) => c.platform === red);
    if (!cuenta || cadena(cuenta.id) === null) {
      throw new Error(
        `Falta conectar ${nombre} en Zernio: conéctala en zernio.com y vuelve a intentar.`,
      );
    }
    if (cuenta.needsReconnection === true) {
      throw new Error(
        `La cuenta de ${nombre} en Zernio necesita reconectarse: hazlo en zernio.com.`,
      );
    }
    return { id: cadena(cuenta.id) as string, username: cadena(cuenta.username) };
  }

  async function subirArchivo(
    episodio: Episodio,
    contexto: ContextoPublicacion,
    secretos: string[],
  ): Promise<string> {
    const { senal, medio } = contexto;
    if (medio.tamano <= 0) throw new Error("El video está vacío.");
    const clave = claveDe(episodio);
    const creada = await api(secretos, "POST", "/media/uploads", {
      cuerpo: { filename: `${episodio.id}.mp4`, contentType: "video/mp4", size: medio.tamano },
      clave: `${clave}:archivo`,
      senal,
    });
    if (!esCorrecta(creada)) throw new Error(mensajeDeApi(nombre, "preparar la subida", creada));
    const datos = leerJson(creada);
    const id = cadena(datos.id);
    const destino = cadena(datos.uploadUrl);
    const publica = cadena(datos.url);
    if (id === null || destino === null) throw new Error("Zernio no preparó la subida del video.");
    secretos.push(destino);

    // Sin lista blanca de dominios: el de `uploadUrl` lo elige Zernio y varía. Se exige HTTPS
    // (lo impone el cliente) y el PUT va sin Authorization: la clave nunca llega a ese host.
    // Sin Authorization: la URL ya lleva la firma.
    const subida = await cliente.pedir("PUT", destino, {
      cabeceras: { "Content-Type": "video/mp4" },
      cuerpo: {
        flujo: () => medio.abrir(),
        tamano: medio.tamano,
        progreso: (enviados) => contexto.progreso(enviados, medio.tamano),
      },
      senal,
    });
    if (!esCorrecta(subida))
      throw new Error(`Zernio respondió ${subida.estado} al subir el video.`);

    const lista = await api(secretos, "POST", `/media/uploads/${encodeURIComponent(id)}/complete`, {
      cuerpo: {},
      clave: `${clave}:completar`,
      senal,
    });
    if (!esCorrecta(lista)) throw new Error(mensajeDeApi(nombre, "cerrar la subida", lista));
    const url = cadena(leerJson(lista).url) ?? publica;
    if (url === null) throw new Error("Zernio no devolvió la dirección del video subido.");
    secretos.push(url);
    return url;
  }

  /** `id` del post; con 202 puede venir solo en `Location` (`/jobs/job_post_{id}`). */
  function idDelPost(respuesta: Respuesta): string | null {
    const datos = leerJson(respuesta);
    const post = objeto(datos.post);
    const directo = cadena(datos.id) ?? cadena(post.id) ?? cadena(datos._id);
    if (directo) return directo;
    const lugar = respuesta.cabeceras.location;
    return typeof lugar === "string" ? (/job_post_([\w-]+)/.exec(lugar)?.[1] ?? null) : null;
  }

  return {
    red,
    programa: true,
    faltantes,
    simular: (episodio, ahora) => simularZernio(episodio, red, ahora, faltantes(), base),

    publicar: (episodio, contexto) =>
      publicarClasificado(contexto, async (punto, secretos) => {
        const { senal } = contexto;
        const clave = claveDe(episodio);
        const cuenta = await buscarCuenta(secretos, senal);
        const url = await subirArchivo(episodio, contexto, secretos);

        // Con esta petición el post puede quedar creado: desde aquí un fallo es «incierto»,
        // salvo un 4xx claro. Repetir con la misma Idempotency-Key no duplica.
        await punto();
        const respuesta = await api(secretos, "POST", "/posts", {
          cuerpo: cuerpoPost(episodio, red, cuenta.id, url, contexto.inmediato),
          clave,
          senal,
        });
        if (
          respuesta.estado >= 400 &&
          respuesta.estado < 500 &&
          !INCIERTOS_4XX.has(respuesta.estado)
        ) {
          throw new ErrorPublicacion(
            "seguro",
            mensajeDeApi(nombre, "crear la publicación", respuesta),
          );
        }
        if (!esCorrecta(respuesta)) {
          throw new Error(mensajeDeApi(nombre, "crear la publicación", respuesta));
        }
        const id = idDelPost(respuesta);
        if (id === null) throw new Error("Zernio no confirmó el id de la publicación.");
        return { estado: "programado", idRemoto: id, url: null, nota: NOTA_PROGRAMADO };
      }),

    async consultar(idRemoto, senal): Promise<EstadoRemoto> {
      const secretos: string[] = [];
      try {
        const respuesta = await api(secretos, "GET", `/posts/${encodeURIComponent(idRemoto)}`, {
          ...(senal ? { senal } : {}),
        });
        if (respuesta.estado === 404) {
          return { estado: "error", mensaje: "El post ya no existe en Zernio." };
        }
        if (!esCorrecta(respuesta)) {
          throw new Error(mensajeDeApi(nombre, "consultar la publicación", respuesta));
        }
        const datos = leerJson(respuesta);
        const post = Object.keys(objeto(datos.post)).length > 0 ? objeto(datos.post) : datos;
        const plataformas = Array.isArray(post.platforms) ? post.platforms.map(objeto) : [];
        const propia = plataformas.find((p) => p.platform === red);
        const estado = cadena(propia?.status) ?? cadena(post.status);
        if (estado === "published") {
          const enlace = cadena(propia?.platformPostUrl);
          return { estado: "publicado", url: enlace && PATRON_URL.test(enlace) ? enlace : null };
        }
        if (estado === "failed" || estado === "cancelled") {
          const detalle =
            cadena(propia?.error) ?? cadena(propia?.errorMessage) ?? cadena(post.error);
          const inicio = estado === "failed" ? "Zernio no pudo publicar" : "Se canceló en Zernio";
          return {
            estado: "error",
            mensaje: sinSecretos(
              `${inicio} en ${nombre}${detalle ? `: ${detalle}` : "."}`,
              secretos,
            ),
          };
        }
        return { estado: "pendiente" };
      } catch (error) {
        throw new Error(
          sinSecretos(error instanceof Error ? error.message : String(error), secretos),
        );
      }
    },

    async cancelar(idRemoto) {
      const secretos: string[] = [];
      try {
        const respuesta = await api(secretos, "DELETE", `/posts/${encodeURIComponent(idRemoto)}`, {
          clave: `borrar-${idRemoto}`,
        });
        if (esCorrecta(respuesta) || respuesta.estado === 404) return;
        throw new Error(mensajeDeApi(nombre, "borrar la publicación programada", respuesta));
      } catch (error) {
        throw new Error(
          sinSecretos(error instanceof Error ? error.message : String(error), secretos),
        );
      }
    },

    async comprobar(): Promise<Comprobacion | null> {
      const secretos: string[] = [];
      try {
        const cuenta = await buscarCuenta(secretos);
        return {
          ok: true,
          mensaje: `Zernio: ${nombre} conectada${cuenta.username ? ` (@${cuenta.username})` : ""}.`,
        };
      } catch (error) {
        const mensaje = error instanceof Error ? error.message : String(error);
        return { ok: false, mensaje: sinSecretos(mensaje, secretos) };
      }
    },
  };
}
