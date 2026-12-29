/**
 * Publicaciones externas (hechas fuera de esta app) de Instagram y TikTok vía Zernio:
 * `GET /accounts/{id}/external-posts` y `POST /accounts/{id}/external-posts/syncs`.
 * El `id` de cada post externo sirve como `postId` en `GET /metrics/posts`.
 */
import { randomUUID } from "node:crypto";
import { type PostExterno, REDES_EXTERNAS, type RedExterna } from "../../compartido/externos.ts";
import { NOMBRES_RED } from "../../compartido/redes.ts";
import { usaZernio } from "../puertos/entorno.ts";
import type { ClienteExternos } from "../puertos/externos.ts";
import {
  cadena,
  correcta,
  credencial,
  type DependenciasAdaptador,
  leerJson,
  objeto,
  sinSecretos,
} from "./comun.ts";
import type { Respuesta } from "./http.ts";

const MAXIMO_PAGINAS = 5;
/** Las cuentas conectadas casi no cambian: se guardan para no gastar peticiones (429). */
const CACHE_CUENTAS_MS = 10 * 60_000;
const SIN_PERMISO = new Set([401, 402, 403]);

export function crearExternosZernio(deps: DependenciasAdaptador): ClienteExternos {
  const { lector, cliente, destinos } = deps;
  /** Ids de cuenta por red, ligados a la clave con la que se pidieron. */
  let guardadas: { llave: string; hasta: number; ids: Map<RedExterna, string> } | null = null;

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

  async function api(
    secretos: string[],
    metodo: "GET" | "POST",
    ruta: string,
    opciones: { escribe?: boolean; senal?: AbortSignal } = {},
  ): Promise<Respuesta> {
    const llave = credencial(lector, "ZERNIO_API_KEY", secretos);
    secretos.push(llave);
    return cliente.pedir(metodo, `${destinos.zernio}${ruta}`, {
      cabeceras: {
        Authorization: `Bearer ${llave}`,
        Accept: "application/json",
        ...(opciones.escribe
          ? { "Content-Type": "application/json", "Idempotency-Key": randomUUID() }
          : {}),
      },
      ...(opciones.escribe ? { cuerpo: { texto: "{}" } } : {}),
      ...(opciones.senal ? { senal: opciones.senal } : {}),
    });
  }

  /** Falla con un mensaje claro si Zernio dice «no tienes acceso» o responde con error. */
  function exigir(respuesta: Respuesta, red: RedExterna, paso: string): void {
    const nombre = NOMBRES_RED[red];
    if (SIN_PERMISO.has(respuesta.estado)) {
      throw new Error(
        respuesta.estado === 402
          ? `Zernio no incluye las publicaciones externas de ${nombre} en tu plan: revisa tu cuenta en zernio.com.`
          : `Zernio no dejó ${paso} de ${nombre} (${respuesta.estado}): revisa ZERNIO_API_KEY o reconecta la cuenta.`,
      );
    }
    if (!correcta(respuesta)) {
      throw new Error(`Zernio respondió ${respuesta.estado} al ${paso} de ${nombre}.`);
    }
  }

  /** Id de la cuenta conectada de esa red; `null` si no hay. Una sola consulta sirve a ambas. */
  async function cuenta(
    secretos: string[],
    red: RedExterna,
    senal?: AbortSignal,
  ): Promise<string | null> {
    const llave = credencial(lector, "ZERNIO_API_KEY", secretos);
    secretos.push(llave);
    let vigentes = guardadas;
    if (vigentes === null || vigentes.llave !== llave || Date.now() >= vigentes.hasta) {
      const respuesta = await api(secretos, "GET", "/accounts", senal ? { senal } : {});
      exigir(respuesta, red, "listar las cuentas");
      const lista = leerJson(respuesta).data;
      const cuentas = (Array.isArray(lista) ? lista : []).map(objeto);
      const ids = new Map<RedExterna, string>();
      for (const actual of REDES_EXTERNAS) {
        const encontrada = cuentas.find((c) => c.platform === actual);
        const id = cadena(encontrada?.id) ?? cadena(encontrada?._id);
        if (id !== null) ids.set(actual, id);
      }
      vigentes = { llave, hasta: Date.now() + CACHE_CUENTAS_MS, ids };
      guardadas = vigentes;
    }
    // También los ids guardados se tapan en los mensajes de cada llamada.
    secretos.push(...vigentes.ids.values());
    return vigentes.ids.get(red) ?? null;
  }

  function aPost(valor: unknown, red: RedExterna): PostExterno | null {
    const fila = objeto(valor);
    const id = cadena(fila.id);
    if (id === null) return null;
    const url = cadena(fila.platformPostUrl);
    return {
      id,
      red,
      platformPostId: cadena(fila.platformPostId),
      url: url !== null && /^https?:\/\//i.test(url) ? url : null,
      texto: typeof fila.content === "string" ? fila.content : "",
      publicadoEn: cadena(fila.publishedAt),
    };
  }

  return {
    disponible: () => usaZernio(lector),

    listar: (red, senal) =>
      protegido(async (secretos) => {
        const id = await cuenta(secretos, red, senal);
        if (id === null) return [];
        const posts: PostExterno[] = [];
        const vistos = new Set<string>();
        let cursor: string | null = null;
        for (let pagina = 0; pagina < MAXIMO_PAGINAS; pagina += 1) {
          const consulta = new URLSearchParams({ limit: "100" });
          if (cursor !== null) consulta.set("cursor", cursor);
          const respuesta = await api(
            secretos,
            "GET",
            `/accounts/${encodeURIComponent(id)}/external-posts?${consulta}`,
            senal ? { senal } : {},
          );
          exigir(respuesta, red, "listar las publicaciones");
          const cuerpo = leerJson(respuesta);
          for (const fila of Array.isArray(cuerpo.data) ? cuerpo.data : []) {
            const post = aPost(fila, red);
            if (post) posts.push(post);
          }
          const paginacion = objeto(cuerpo.pagination);
          const siguiente = cadena(paginacion.nextCursor) ?? cadena(paginacion.cursor);
          if (siguiente === null || vistos.has(siguiente)) break;
          vistos.add(siguiente);
          cursor = siguiente;
        }
        return posts;
      }),

    sincronizar: (red, senal) =>
      protegido(async (secretos) => {
        const id = await cuenta(secretos, red, senal);
        if (id === null) return false;
        const respuesta = await api(
          secretos,
          "POST",
          `/accounts/${encodeURIComponent(id)}/external-posts/syncs`,
          { escribe: true, ...(senal ? { senal } : {}) },
        );
        exigir(respuesta, red, "sincronizar las publicaciones");
        return true;
      }),
  };
}
