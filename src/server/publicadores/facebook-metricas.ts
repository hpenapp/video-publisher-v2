/**
 * Métricas del video de Facebook con el token de página actual (solo lectura):
 * `GET /{video}?fields=views,likes.summary(true).limit(0),comments.summary(true).limit(0)`.
 * Un error de permisos de Graph (190, 10, 200…) queda como «sin permiso».
 */
import { metricasVacias } from "../../compartido/metricas.ts";
import type { Publicador } from "../puertos/publicador.ts";
import {
  cadena,
  correcta,
  credencial,
  type DependenciasAdaptador,
  leerJson,
  objeto,
  sinSecretos,
} from "./comun.ts";
import { versionGraph } from "./meta.ts";

/** Códigos de Graph que significan «sin permiso o token inválido». */
const CODIGOS_PERMISO = new Set([10, 190, 200, 102]);

const entero = (valor: unknown): number | null =>
  typeof valor === "number" && Number.isFinite(valor) ? valor : null;

export function crearMetricasFacebook({
  lector,
  cliente,
  destinos,
}: DependenciasAdaptador): Pick<Publicador, "metricas"> {
  return {
    async metricas(idRemoto, senal) {
      const secretos: string[] = [];
      try {
        const token = credencial(lector, "META_PAGE_ACCESS_TOKEN", secretos);
        const campos = "views,likes.summary(true).limit(0),comments.summary(true).limit(0)";
        const url = `${destinos.graph}/${versionGraph(lector)}/${encodeURIComponent(idRemoto)}?fields=${encodeURIComponent(campos)}`;
        const respuesta = await cliente.pedir("GET", url, {
          cabeceras: { Authorization: `Bearer ${token}` },
          ...(senal ? { senal } : {}),
        });
        const cuerpo = leerJson(respuesta);
        if (!correcta(respuesta)) {
          const codigo = entero(objeto(cuerpo.error).code);
          if (
            respuesta.estado === 401 ||
            respuesta.estado === 403 ||
            (codigo !== null && CODIGOS_PERMISO.has(codigo))
          ) {
            return {
              estado: "sin_permiso",
              mensaje:
                "Facebook no dejó leer las métricas con el token actual: falta el permiso de lectura de la página.",
            };
          }
          throw new Error(
            `Facebook respondió ${respuesta.estado} al leer las métricas${cadena(objeto(cuerpo.error).message) ? `: ${cadena(objeto(cuerpo.error).message)}` : "."}`,
          );
        }
        const resumen = (campo: string) =>
          entero(objeto(objeto(cuerpo[campo]).summary).total_count);
        const metricas = {
          ...metricasVacias(),
          vistas: entero(cuerpo.views),
          meGusta: resumen("likes"),
          comentarios: resumen("comments"),
        };
        return Object.values(metricas).every((v) => v === null)
          ? { estado: "pendiente" }
          : { estado: "ok", metricas };
      } catch (error) {
        throw new Error(
          sinSecretos(error instanceof Error ? error.message : String(error), secretos),
        );
      }
    },
  };
}
