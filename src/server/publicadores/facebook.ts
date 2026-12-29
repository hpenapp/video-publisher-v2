/** Facebook Reels programados (plan F4). */
import { textoCompleto } from "../../compartido/contadores.ts";
import { fechaEfectiva } from "../../compartido/estados.ts";
import { instante } from "../../compartido/fechas.ts";
import type { Episodio } from "../../compartido/tipos.ts";
import { faltantesDe } from "../puertos/entorno.ts";
import type { Publicador, Simulacion } from "../puertos/publicador.ts";
import {
  cadena,
  credencial,
  type DependenciasAdaptador,
  exigirCorrecta,
  formulario,
  publicarClasificado,
  simulacion,
} from "./comun.ts";
import { comprobarMeta, subirAMeta, versionGraph, versionVisible } from "./meta.ts";

const NOTA = "Programado. Comprueba hora y etiqueta de IA en Meta Business Suite.";

export function cuerpoFacebook(episodio: Episodio): Record<string, string> {
  const { texto, hashtags } = episodio.redes.facebook;
  return {
    upload_phase: "finish",
    video_state: "SCHEDULED",
    scheduled_publish_time: String(
      Math.floor(instante(fechaEfectiva(episodio, "facebook")) / 1000),
    ),
    description: textoCompleto("facebook", texto, hashtags),
    is_ai_generated: String(episodio.aiDisclosure),
  };
}

export function simularFacebook(
  episodio: Episodio,
  ahora: Date,
  faltan: readonly string[],
  version: string,
): Simulacion {
  const recurso = `https://graph.facebook.com/${version}/{META_PAGE_ID}/video_reels`;
  return simulacion(episodio, "facebook", ahora, faltan, {
    programa: true,
    payload: {
      pasos: [
        `POST ${recurso} {upload_phase: start}`,
        "POST {upload_url} con el video",
        `POST ${recurso} con el cuerpo`,
      ],
      cuerpo: cuerpoFacebook(episodio),
    },
    pendientes: [
      "Facebook no tiene casilla «para niños»: revisa comentarios y mensajes.",
      "Comprueba en Meta Business Suite la hora, la etiqueta de IA y la portada.",
    ],
  });
}

export function crearFacebook(deps: DependenciasAdaptador): Publicador {
  const { lector, cliente, destinos } = deps;
  const faltantes = () => faltantesDe("facebook", lector);

  return {
    red: "facebook",
    faltantes,
    simular: (episodio, ahora) =>
      simularFacebook(episodio, ahora, faltantes(), versionVisible(lector)),

    publicar: (episodio, contexto) =>
      publicarClasificado(contexto, async (punto, secretos) => {
        const { senal } = contexto;
        const token = credencial(lector, "META_PAGE_ACCESS_TOKEN", secretos);
        const pagina = credencial(lector, "META_PAGE_ID", secretos);
        const recurso = `${destinos.graph}/${versionGraph(lector)}/${encodeURIComponent(pagina)}/video_reels`;

        const inicio = await cliente.pedir("POST", recurso, {
          ...formulario({ upload_phase: "start", access_token: token }),
          senal,
        });
        const datos = exigirCorrecta(inicio, "Facebook", "iniciar la subida");
        const id = cadena(datos.video_id);
        const recibida = cadena(datos.upload_url);
        if (id === null || recibida === null) throw new Error("Facebook no inició la subida.");
        secretos.push(recibida);
        const subida = cliente.validarSubida(recibida, "facebook.com");
        await subirAMeta(deps, subida, token, contexto, "Facebook");

        // Hasta aquí nada queda programado; «finish» es lo irreversible.
        await punto(id);
        const fin = await cliente.pedir("POST", recurso, {
          ...formulario({ ...cuerpoFacebook(episodio), video_id: id, access_token: token }),
          senal,
        });
        if (!exigirCorrecta(fin, "Facebook", "programar el reel").success) {
          throw new Error("Facebook no confirmó la programación.");
        }
        return { estado: "programado", idRemoto: id, url: null, nota: NOTA };
      }),

    comprobar: () => comprobarMeta(deps, "META_PAGE_ID"),
  };
}
