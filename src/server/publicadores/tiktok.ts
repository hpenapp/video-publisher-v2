/** TikTok Content Posting API, modo buzón: el video se termina en el celular (plan F4). */
import { textoCompleto } from "../../compartido/contadores.ts";
import { fechaEfectiva } from "../../compartido/estados.ts";
import type { Episodio } from "../../compartido/tipos.ts";
import { faltantesDe } from "../puertos/entorno.ts";
import type { Publicador, Simulacion } from "../puertos/publicador.ts";
import {
  cadena,
  credencial,
  type DependenciasAdaptador,
  exigirCorrecta,
  formulario,
  objeto,
  publicarClasificado,
  simulacion,
} from "./comun.ts";

export interface Troceo {
  /** Hasta este tamaño va en un solo trozo. */
  maximoUnico: number;
  trozo: number;
}

export const TROCEO: Troceo = { maximoUnico: 64 * 1024 * 1024, trozo: 32 * 1024 * 1024 };
const RUTA_INICIO = "/v2/post/publish/inbox/video/init/";
const NOTA = "En el buzón de TikTok: termina en el celular y luego márcalo aquí.";

/** Con varios trozos, el último se lleva el sobrante. */
export function origenTiktok(tamano: number, troceo: Troceo = TROCEO) {
  const unico = tamano <= troceo.maximoUnico;
  return {
    source: "FILE_UPLOAD",
    video_size: tamano,
    chunk_size: unico ? tamano : troceo.trozo,
    total_chunk_count: unico ? 1 : Math.floor(tamano / troceo.trozo),
  };
}

export function simularTiktok(
  episodio: Episodio,
  ahora: Date,
  faltan: readonly string[],
): Simulacion {
  const { texto, hashtags } = episodio.redes.tiktok;
  const fecha = fechaEfectiva(episodio, "tiktok");
  return simulacion(episodio, "tiktok", ahora, faltan, {
    programa: false,
    payload: {
      pasos: [`POST https://open.tiktokapis.com${RUTA_INICIO}`, "PUT {upload_url} por trozos"],
      textoParaPegarEnElCelular: textoCompleto("tiktok", texto, hashtags),
    },
    pendientes: [
      "Abrir el aviso de TikTok en el celular y pegar el texto.",
      "Activar «Contenido generado por IA».",
      `Cambiar la visibilidad a pública y publicar el ${fecha.slice(0, 10)} a las ${fecha.slice(11, 16)}.`,
      "TikTok no tiene casilla «para niños»: revisa quién puede comentar.",
    ],
  });
}

export function crearTiktok(deps: DependenciasAdaptador, troceo: Troceo = TROCEO): Publicador {
  const { lector, cliente, destinos } = deps;
  const faltantes = () => faltantesDe("tiktok", lector);

  async function pedirToken(secretos: string[], senal: AbortSignal): Promise<string> {
    const renueva =
      lector.leer("TIKTOK_CLIENT_KEY") &&
      lector.leer("TIKTOK_CLIENT_SECRET") &&
      lector.leer("TIKTOK_REFRESH_TOKEN");
    if (!renueva) return credencial(lector, "TIKTOK_ACCESS_TOKEN", secretos);
    const respuesta = await cliente.pedir("POST", `${destinos.tiktok}/v2/oauth/token/`, {
      ...formulario({
        client_key: credencial(lector, "TIKTOK_CLIENT_KEY", secretos),
        client_secret: credencial(lector, "TIKTOK_CLIENT_SECRET", secretos),
        grant_type: "refresh_token",
        refresh_token: credencial(lector, "TIKTOK_REFRESH_TOKEN", secretos),
      }),
      senal,
    });
    const token = cadena(exigirCorrecta(respuesta, "TikTok", "renovar el acceso").access_token);
    if (token === null) throw new Error("TikTok no renovó el token.");
    secretos.push(token);
    return token;
  }

  return {
    red: "tiktok",
    faltantes,
    simular: (episodio, ahora) => simularTiktok(episodio, ahora, faltantes()),

    publicar: (_episodio, contexto) =>
      publicarClasificado(contexto, async (punto, secretos) => {
        const { senal, medio } = contexto;
        const { tamano } = medio;
        if (tamano <= 0) throw new Error("El video está vacío.");
        const token = await pedirToken(secretos, senal);
        const origen = origenTiktok(tamano, troceo);

        const inicio = await cliente.pedir("POST", `${destinos.tiktok}${RUTA_INICIO}`, {
          cabeceras: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json; charset=UTF-8",
          },
          cuerpo: { texto: JSON.stringify({ source_info: origen }) },
          senal,
        });
        const datos = objeto(exigirCorrecta(inicio, "TikTok", "iniciar la subida").data);
        const id = cadena(datos.publish_id);
        const recibida = cadena(datos.upload_url);
        if (id === null || recibida === null) throw new Error("TikTok no inició la subida.");
        secretos.push(recibida);
        const subida = cliente.validarSubida(recibida, "tiktokapis.com");

        for (let numero = 0; numero < origen.total_chunk_count; numero += 1) {
          const ultimo = numero === origen.total_chunk_count - 1;
          const desde = numero * origen.chunk_size;
          const hasta = (ultimo ? tamano : desde + origen.chunk_size) - 1;
          // Con el último trozo, el video ya aparece en el buzón.
          if (ultimo) await punto(id);
          const respuesta = await cliente.pedir("PUT", subida, {
            cabeceras: {
              "Content-Type": "video/mp4",
              "Content-Range": `bytes ${desde}-${hasta}/${tamano}`,
            },
            cuerpo: {
              flujo: () => medio.abrir(desde, hasta),
              tamano: hasta - desde + 1,
              progreso: (enviados) => contexto.progreso(desde + enviados, tamano),
            },
            senal,
          });
          exigirCorrecta(respuesta, "TikTok", "subir el video");
        }
        // Sigue «aprobado»: está en el buzón, ni programado ni publicado.
        return { estado: "aprobado", idRemoto: id, url: null, nota: NOTA };
      }),

    // Renovar puede rotar el token: no se comprueba.
    comprobar: async () => null,
  };
}
