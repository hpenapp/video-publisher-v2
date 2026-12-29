/** Instagram Reels con subida reanudable. La API no programa: publica en el momento (plan F4). */
import { setTimeout as esperar } from "node:timers/promises";
import { textoCompleto } from "../../compartido/contadores.ts";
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

/** Espera a que Instagram procese el video. */
export interface Sondeo {
  intentos: number;
  pausaMs: number;
}

export const SONDEO: Sondeo = { intentos: 60, pausaMs: 5000 };
const NOTA_SIN_ENLACE = "Publicado, sin enlace: cópialo desde Instagram.";

export function cuerpoInstagram(episodio: Episodio): Record<string, string> {
  const { texto, hashtags } = episodio.redes.instagram;
  return {
    media_type: "REELS",
    upload_type: "resumable",
    caption: textoCompleto("instagram", texto, hashtags),
    share_to_feed: "true",
    is_ai_generated: String(episodio.aiDisclosure),
  };
}

export function simularInstagram(
  episodio: Episodio,
  ahora: Date,
  faltan: readonly string[],
  version: string,
): Simulacion {
  const graph = `https://graph.facebook.com/${version}`;
  return simulacion(episodio, "instagram", ahora, faltan, {
    programa: false,
    payload: {
      pasos: [
        `POST ${graph}/{META_IG_USER_ID}/media con el cuerpo`,
        `POST https://rupload.facebook.com/ig-api-upload/${version}/{contenedor} con el video`,
        `GET ${graph}/{contenedor}?fields=status_code hasta FINISHED`,
        `POST ${graph}/{META_IG_USER_ID}/media_publish (publica en ese momento)`,
      ],
      cuerpo: cuerpoInstagram(episodio),
    },
    pendientes: [
      "La API de Instagram no programa: usa Meta Business Suite o «Publicar ahora».",
      "Instagram no tiene casilla «para niños»: revisa comentarios y mensajes.",
      "La portada no se envía por API.",
    ],
  });
}

export function crearInstagram(deps: DependenciasAdaptador, sondeo: Sondeo = SONDEO): Publicador {
  const { lector, cliente, destinos } = deps;
  const faltantes = () => faltantesDe("instagram", lector);

  return {
    red: "instagram",
    faltantes,
    simular: (episodio, ahora) =>
      simularInstagram(episodio, ahora, faltantes(), versionVisible(lector)),

    publicar: (episodio, contexto) =>
      publicarClasificado(contexto, async (punto, secretos) => {
        const { senal } = contexto;
        const token = credencial(lector, "META_PAGE_ACCESS_TOKEN", secretos);
        const usuario = credencial(lector, "META_IG_USER_ID", secretos);
        const version = versionGraph(lector);
        const graph = `${destinos.graph}/${version}`;
        const cuenta = `${graph}/${encodeURIComponent(usuario)}`;
        const bearer = { Authorization: `Bearer ${token}` };

        const creado = await cliente.pedir("POST", `${cuenta}/media`, {
          ...formulario({ ...cuerpoInstagram(episodio), access_token: token }),
          senal,
        });
        const datos = exigirCorrecta(creado, "Instagram", "crear el contenedor");
        const id = cadena(datos.id);
        if (id === null) throw new Error("Instagram no creó el contenedor.");
        const recibida =
          cadena(datos.uri) ??
          `${destinos.subidaMeta}/ig-api-upload/${version}/${encodeURIComponent(id)}`;
        secretos.push(recibida);
        const subida = cliente.validarSubida(recibida, "facebook.com");
        await subirAMeta(deps, subida, token, contexto, "Instagram");

        for (let intento = 1; ; intento += 1) {
          const consulta = await cliente.pedir(
            "GET",
            `${graph}/${encodeURIComponent(id)}?fields=status_code`,
            { cabeceras: bearer, senal },
          );
          const codigo = exigirCorrecta(consulta, "Instagram", "consultar el estado").status_code;
          if (codigo === "FINISHED") break;
          if (codigo === "ERROR" || codigo === "EXPIRED") {
            throw new Error(`Instagram no procesó el video (${codigo}).`);
          }
          if (intento >= sondeo.intentos) {
            throw new Error("Instagram sigue procesando: no se publicó.");
          }
          await esperar(sondeo.pausaMs, undefined, { signal: senal });
        }

        await punto(id);
        const publicado = await cliente.pedir("POST", `${cuenta}/media_publish`, {
          ...formulario({ creation_id: id, access_token: token }),
          senal,
        });
        const media = cadena(exigirCorrecta(publicado, "Instagram", "publicar").id);
        if (media === null) throw new Error("Instagram no confirmó la publicación.");

        // Ya está publicado: que falte el enlace no es un fallo.
        let enlace: string | null = null;
        try {
          const respuesta = await cliente.pedir(
            "GET",
            `${graph}/${encodeURIComponent(media)}?fields=permalink`,
            { cabeceras: bearer, senal },
          );
          const permalink = cadena(
            exigirCorrecta(respuesta, "Instagram", "pedir el enlace").permalink,
          );
          if (permalink?.startsWith("https://")) enlace = permalink;
        } catch {
          enlace = null;
        }
        return enlace
          ? { estado: "publicado", idRemoto: media, url: enlace, nota: "Publicado." }
          : { estado: "programado", idRemoto: media, url: null, nota: NOTA_SIN_ENLACE };
      }),

    comprobar: () => comprobarMeta(deps, "META_IG_USER_ID"),
  };
}
