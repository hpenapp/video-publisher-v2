/**
 * Estadísticas públicas del video en YouTube (`videos.list?part=statistics`, solo lectura) con las
 * credenciales de la subida. Si el permiso de esa credencial no alcanza, YouTube responde 401/403
 * y queda «sin permiso»: no es un error del sistema.
 */
import { metricasVacias } from "../../compartido/metricas.ts";
import type { Publicador } from "../puertos/publicador.ts";
import {
  cadena,
  correcta,
  credencial,
  type DependenciasAdaptador,
  formulario,
  leerJson,
  objeto,
  sinSecretos,
} from "./comun.ts";

const entero = (valor: unknown): number | null => {
  const n = typeof valor === "string" ? Number(valor) : valor;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
};

export function crearMetricasYoutube({
  lector,
  cliente,
  destinos,
}: DependenciasAdaptador): Pick<Publicador, "metricas"> {
  return {
    async metricas(idRemoto, senal) {
      const secretos: string[] = [];
      try {
        const { cabeceras, cuerpo } = formulario({
          client_id: credencial(lector, "YOUTUBE_CLIENT_ID", secretos),
          client_secret: credencial(lector, "YOUTUBE_CLIENT_SECRET", secretos),
          refresh_token: credencial(lector, "YOUTUBE_REFRESH_TOKEN", secretos),
          grant_type: "refresh_token",
        });
        const token = await cliente.pedir("POST", `${destinos.oauthGoogle}/token`, {
          cabeceras,
          cuerpo,
          ...(senal ? { senal } : {}),
        });
        const acceso = cadena(leerJson(token).access_token);
        if (!correcta(token) || acceso === null) {
          // Una credencial rechazada (`invalid_grant`…) no se arregla reintentando.
          if (token.estado >= 400 && token.estado < 500) {
            return {
              estado: "sin_permiso",
              mensaje: "Google no renovó el acceso de YouTube: revisa las credenciales.",
            };
          }
          throw new Error(`Google respondió ${token.estado} al renovar el acceso.`);
        }
        secretos.push(acceso);
        const consulta = new URLSearchParams({ part: "statistics", id: idRemoto });
        const respuesta = await cliente.pedir(
          "GET",
          `${destinos.apiGoogle}/youtube/v3/videos?${consulta}`,
          { cabeceras: { Authorization: `Bearer ${acceso}` }, ...(senal ? { senal } : {}) },
        );
        if (respuesta.estado === 401 || respuesta.estado === 403) {
          return {
            estado: "sin_permiso",
            mensaje:
              "YouTube no dejó leer las estadísticas con este permiso: vuelve a autorizar con acceso de lectura.",
          };
        }
        if (!correcta(respuesta)) {
          throw new Error(`YouTube respondió ${respuesta.estado} al leer las estadísticas.`);
        }
        const items = leerJson(respuesta).items;
        const estadisticas = objeto(objeto(Array.isArray(items) ? items[0] : null).statistics);
        if (Object.keys(estadisticas).length === 0) return { estado: "pendiente" };
        return {
          estado: "ok",
          metricas: {
            ...metricasVacias(),
            vistas: entero(estadisticas.viewCount),
            meGusta: entero(estadisticas.likeCount),
            comentarios: entero(estadisticas.commentCount),
          },
        };
      } catch (error) {
        throw new Error(
          sinSecretos(error instanceof Error ? error.message : String(error), secretos),
        );
      }
    },
  };
}
