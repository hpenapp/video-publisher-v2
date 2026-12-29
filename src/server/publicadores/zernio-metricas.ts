/**
 * Métricas de Instagram y TikTok vía la API v2 de Zernio (solo lectura): `GET /metrics/posts` por
 * post y, para «mejores horas», `GET /accounts` + `GET /metrics/posts?groupBy=dayOfWeek,hour`.
 * Zernio guarda los números en caché unos 60 min y los sincroniza cada ~90: leer más seguido no aporta nada.
 * Franjas v2 (`PostMetricSlot`, documentación oficial): `dayOfWeek` 1 = lunes … 7, `hour` en UTC.
 */
import type { CampoMetrica, Metricas } from "../../compartido/metricas.ts";
import { CAMPOS_METRICA, metricasVacias } from "../../compartido/metricas.ts";
import { NOMBRES_RED } from "../../compartido/redes.ts";
import type { FranjaRemota, Publicador } from "../puertos/publicador.ts";
import {
  cadena,
  correcta,
  credencial,
  type DependenciasAdaptador,
  type Json,
  leerJson,
  objeto,
  sinSecretos,
} from "./comun.ts";
import type { RedZernio } from "./zernio.ts";

/** Nombre de la métrica en Zernio → campo propio. */
const CAMPOS_ZERNIO: Record<CampoMetrica, string> = {
  vistas: "views",
  alcance: "reach",
  impresiones: "impressions",
  meGusta: "likes",
  comentarios: "comments",
  compartidos: "shares",
  guardados: "saves",
};

const numero = (valor: unknown): number | null =>
  typeof valor === "number" && Number.isFinite(valor) ? valor : null;

/** Respuestas por las que Zernio dice «no tienes acceso» (clave, plan o complemento de analytics). */
const SIN_PERMISO = new Set([401, 402, 403]);

export function crearMetricasZernio(
  red: RedZernio,
  deps: DependenciasAdaptador,
): Pick<Publicador, "metricas" | "mejoresHoras"> {
  const { lector, cliente, destinos } = deps;
  const nombre = NOMBRES_RED[red];

  async function leer(secretos: string[], ruta: string, senal?: AbortSignal) {
    const llave = credencial(lector, "ZERNIO_API_KEY", secretos);
    secretos.push(llave);
    return cliente.pedir("GET", `${destinos.zernio}${ruta}`, {
      cabeceras: { Authorization: `Bearer ${llave}`, Accept: "application/json" },
      ...(senal ? { senal } : {}),
    });
  }

  function mensajeSinPermiso(estado: number, cuerpo: Json): string {
    const codigo = cadena(objeto(cuerpo.error).code);
    if (estado === 402) {
      return `Zernio no incluye las métricas de ${nombre} en tu plan (${codigo ?? 402}): revisa tu cuenta en zernio.com.`;
    }
    return `Zernio no dejó leer las métricas de ${nombre} (${codigo ?? estado}): revisa ZERNIO_API_KEY o reconecta la cuenta.`;
  }

  /** Cualquier fallo pasajero sale como `Error` ya sin la clave ni URL. */
  async function protegido<T>(accion: (secretos: string[]) => Promise<T>): Promise<T> {
    const secretos: string[] = [];
    try {
      return await accion(secretos);
    } catch (error) {
      throw new Error(
        sinSecretos(error instanceof Error ? error.message : String(error), secretos),
      );
    }
  }

  return {
    metricas: (idRemoto, senal) =>
      protegido(async (secretos) => {
        const consulta = new URLSearchParams({
          postId: idRemoto,
          granularity: "total",
          metrics: CAMPOS_METRICA.map((campo) => CAMPOS_ZERNIO[campo]).join(","),
        });
        const respuesta = await leer(secretos, `/metrics/posts?${consulta}`, senal);
        const cuerpo = leerJson(respuesta);
        if (SIN_PERMISO.has(respuesta.estado)) {
          return { estado: "sin_permiso", mensaje: mensajeSinPermiso(respuesta.estado, cuerpo) };
        }
        if (!correcta(respuesta)) {
          throw new Error(
            `Zernio respondió ${respuesta.estado} al leer las métricas de ${nombre}.`,
          );
        }
        const filas = (Array.isArray(cuerpo.data) ? cuerpo.data : []).map(objeto);
        const fila = filas.find((f) => f.platform === red) ?? filas[0];
        if (!fila || fila.syncStatus === "pending" || fila.syncStatus === "unavailable") {
          return { estado: "pendiente" };
        }
        const crudas = objeto(fila.metrics);
        const metricas: Metricas = metricasVacias();
        for (const campo of CAMPOS_METRICA) metricas[campo] = numero(crudas[CAMPOS_ZERNIO[campo]]);
        return CAMPOS_METRICA.every((campo) => metricas[campo] === null)
          ? { estado: "pendiente" }
          : { estado: "ok", metricas };
      }),

    mejoresHoras: (senal) =>
      protegido(async (secretos) => {
        const cuentas = await leer(secretos, "/accounts", senal);
        if (!correcta(cuentas))
          throw new Error(`Zernio respondió ${cuentas.estado} al listar las cuentas.`);
        const lista = leerJson(cuentas).data;
        const cuenta = (Array.isArray(lista) ? lista : [])
          .map(objeto)
          .find((c) => c.platform === red);
        const id = cadena(cuenta?.id);
        if (id === null) return [];
        secretos.push(id);
        const consulta = new URLSearchParams({
          accountId: id,
          groupBy: "dayOfWeek,hour",
          granularity: "total",
          metrics: "engagement",
        });
        const respuesta = await leer(secretos, `/metrics/posts?${consulta}`, senal);
        if (!correcta(respuesta)) {
          throw new Error(`Zernio respondió ${respuesta.estado} al leer las mejores horas.`);
        }
        const franjas: FranjaRemota[] = [];
        for (const fila of (Array.isArray(leerJson(respuesta).data)
          ? leerJson(respuesta).data
          : []) as unknown[]) {
          const f = objeto(fila);
          // v2: `dayOfWeek` 1 = lunes … 7; la ruta antigua: `day_of_week` 0 = lunes.
          const dia =
            numero(f.dayOfWeek) !== null
              ? (numero(f.dayOfWeek) as number) - 1
              : numero(f.day_of_week);
          const hora = numero(f.hour);
          const publicaciones = numero(f.postCount) ?? numero(f.post_count) ?? 0;
          const total = numero(objeto(f.metrics).engagement);
          const promedio =
            numero(f.avg_engagement) ??
            (total !== null && publicaciones > 0 ? total / publicaciones : null);
          if (dia === null || hora === null || promedio === null || dia < 0 || dia > 6) continue;
          franjas.push({ dia, hora, promedio, publicaciones });
        }
        return franjas;
      }),
  };
}
