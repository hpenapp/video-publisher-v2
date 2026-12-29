/** YouTube Data API v3: subida reanudable, en privado y con `publishAt` (plan F4). */
import { textoCompleto } from "../../compartido/contadores.ts";
import { fechaEfectiva } from "../../compartido/estados.ts";
import type { Episodio } from "../../compartido/tipos.ts";
import { faltantesDe } from "../puertos/entorno.ts";
import {
  ErrorPublicacion,
  type EstadoRemoto,
  type Publicador,
  type Simulacion,
} from "../puertos/publicador.ts";
import {
  cadena,
  correcta,
  credencial,
  type DependenciasAdaptador,
  exigirCorrecta,
  formulario,
  leerJson,
  motivo,
  objeto,
  publicarClasificado,
  simulacion,
  sinSecretos,
} from "./comun.ts";

const RUTA_SUBIDA = "/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status";
const NOTA = "Programado. Revisa en Studio la audiencia, la etiqueta de IA y la portada.";
const NOTA_SIN_FECHA = "Subido, pero YouTube no confirmó la fecha: revisa en Studio";

export function cuerpoYoutube(episodio: Episodio) {
  const { titulo, texto, hashtags } = episodio.redes.youtube;
  return {
    snippet: {
      title: titulo ?? "",
      description: textoCompleto("youtube", texto, hashtags),
      tags: hashtags.map((hashtag) => hashtag.replace(/^#+/, "")),
      categoryId: "1",
      defaultLanguage: "es-MX",
      defaultAudioLanguage: "es-MX",
    },
    status: {
      // `publishAt` solo funciona con el video en privado.
      privacyStatus: "private",
      publishAt: fechaEfectiva(episodio, "youtube"),
      selfDeclaredMadeForKids: episodio.madeForKids,
      containsSyntheticMedia: episodio.aiDisclosure,
    },
  };
}

export function simularYoutube(
  episodio: Episodio,
  ahora: Date,
  faltan: readonly string[],
): Simulacion {
  return simulacion(episodio, "youtube", ahora, faltan, {
    programa: true,
    payload: {
      pasos: [`POST https://www.googleapis.com${RUTA_SUBIDA}`, "PUT {url_de_subida} con el video"],
      cuerpo: cuerpoYoutube(episodio),
    },
    pendientes: [
      "Subir la portada en YouTube Studio (no se envía por API).",
      "Revisar en Studio «Creado para niños» y «Contenido alterado o sintético».",
    ],
  });
}

export function crearYoutube({ lector, cliente, destinos }: DependenciasAdaptador): Publicador {
  const faltantes = () => faltantesDe("youtube", lector);

  async function pedirToken(secretos: string[], senal: AbortSignal): Promise<string> {
    const { cabeceras, cuerpo } = formulario({
      client_id: credencial(lector, "YOUTUBE_CLIENT_ID", secretos),
      client_secret: credencial(lector, "YOUTUBE_CLIENT_SECRET", secretos),
      refresh_token: credencial(lector, "YOUTUBE_REFRESH_TOKEN", secretos),
      grant_type: "refresh_token",
    });
    const respuesta = await cliente.pedir("POST", `${destinos.oauthGoogle}/token`, {
      cabeceras,
      cuerpo,
      senal,
    });
    const token = cadena(exigirCorrecta(respuesta, "Google", "renovar el acceso").access_token);
    if (token === null) throw new Error("Google no devolvió access_token.");
    secretos.push(token);
    return token;
  }

  return {
    red: "youtube",
    sondearSoloVencidos: true,
    faltantes,
    simular: (episodio, ahora) => simularYoutube(episodio, ahora, faltantes()),

    publicar: (episodio, contexto) =>
      publicarClasificado(contexto, async (punto, secretos) => {
        const { senal, medio } = contexto;
        const autorizacion = `Bearer ${await pedirToken(secretos, senal)}`;
        const inicio = await cliente.pedir("POST", `${destinos.apiGoogle}${RUTA_SUBIDA}`, {
          cabeceras: {
            Authorization: autorizacion,
            "Content-Type": "application/json; charset=UTF-8",
            "X-Upload-Content-Length": String(medio.tamano),
            "X-Upload-Content-Type": "video/mp4",
          },
          cuerpo: { texto: JSON.stringify(cuerpoYoutube(episodio)) },
          senal,
        });
        exigirCorrecta(inicio, "YouTube", "iniciar la subida");
        const recibida = inicio.cabeceras.location;
        if (recibida) secretos.push(recibida);
        const subida = cliente.validarSubida(recibida, "googleapis.com");

        await punto();
        const respuesta = await cliente.pedir("PUT", subida, {
          cabeceras: { Authorization: autorizacion, "Content-Type": "video/mp4" },
          cuerpo: {
            flujo: () => medio.abrir(),
            tamano: medio.tamano,
            progreso: (enviados) => contexto.progreso(enviados, medio.tamano),
          },
          senal,
        });
        // Único caso seguro tras el punto: YouTube rechazó los bytes con un 4xx.
        if (respuesta.estado >= 400 && respuesta.estado < 500) {
          throw new ErrorPublicacion("seguro", motivo("YouTube", "subir el video", respuesta));
        }
        if (!correcta(respuesta)) {
          throw new Error(motivo("YouTube", "subir el video", respuesta));
        }
        const datos = leerJson(respuesta);
        const id = cadena(datos.id);
        if (id === null) throw new Error("YouTube no confirmó el id del video.");
        return {
          estado: "programado",
          idRemoto: id,
          url: `https://www.youtube.com/shorts/${encodeURIComponent(id)}`,
          nota: cadena(objeto(datos.status).publishAt) ? NOTA : NOTA_SIN_FECHA,
        };
      }),

    /** Solo lectura: confirma si un video programado ya es público (`videos.list?part=status`). */
    async consultar(idRemoto, senal): Promise<EstadoRemoto> {
      const secretos: string[] = [];
      try {
        const token = await pedirToken(secretos, senal ?? AbortSignal.timeout(30_000));
        const consulta = new URLSearchParams({ part: "status", id: idRemoto });
        const respuesta = await cliente.pedir(
          "GET",
          `${destinos.apiGoogle}/youtube/v3/videos?${consulta}`,
          { cabeceras: { Authorization: `Bearer ${token}` }, ...(senal ? { senal } : {}) },
        );
        // Sin el permiso de lectura no se sabe nada: no es un error del video.
        if (respuesta.estado === 401 || respuesta.estado === 403) return { estado: "pendiente" };
        if (!correcta(respuesta)) {
          throw new Error(motivo("YouTube", "consultar el estado del video", respuesta));
        }
        const items = leerJson(respuesta).items;
        const estado = objeto(objeto(Array.isArray(items) ? items[0] : null).status);
        if (Object.keys(estado).length === 0) return { estado: "pendiente" };
        const subida = cadena(estado.uploadStatus);
        if (subida === "rejected" || subida === "failed" || subida === "deleted") {
          const razon = cadena(estado.rejectionReason) ?? cadena(estado.failureReason) ?? subida;
          return {
            estado: "error",
            mensaje: sinSecretos(`YouTube no publicó el video (${razon}).`, secretos),
          };
        }
        if (cadena(estado.privacyStatus) === "public") {
          return {
            estado: "publicado",
            url: `https://www.youtube.com/shorts/${encodeURIComponent(idRemoto)}`,
          };
        }
        return { estado: "pendiente" };
      } catch (error) {
        throw new Error(
          sinSecretos(error instanceof Error ? error.message : String(error), secretos),
        );
      }
    },

    async comprobar() {
      const secretos: string[] = [];
      try {
        await pedirToken(secretos, AbortSignal.timeout(30_000));
        return { ok: true, mensaje: "Google aceptó las credenciales." };
      } catch (error) {
        return { ok: false, mensaje: sinSecretos((error as Error).message, secretos) };
      }
    },
  };
}
