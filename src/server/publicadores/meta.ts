/** Lo común a Facebook e Instagram en la Graph API. */
import type { LectorEntorno } from "../puertos/entorno.ts";
import type { Comprobacion, ContextoPublicacion } from "../puertos/publicador.ts";
import { credencial, type DependenciasAdaptador, exigirCorrecta, sinSecretos } from "./comun.ts";

export const VERSION_GRAPH = "v24.0";

/** La versión va dentro de la ruta: solo se admite la forma `vNN.N`. */
export function versionGraph(lector: LectorEntorno): string {
  const version = lector.leer("META_GRAPH_VERSION") ?? VERSION_GRAPH;
  if (!/^v\d{1,3}\.\d{1,2}$/.test(version)) {
    throw new Error("META_GRAPH_VERSION no tiene la forma vNN.N.");
  }
  return version;
}

export function versionVisible(lector: LectorEntorno): string {
  try {
    return versionGraph(lector);
  } catch {
    return "{META_GRAPH_VERSION}";
  }
}

/** Subida binaria de Meta (`rupload`), igual para ambas redes. */
export async function subirAMeta(
  { cliente }: DependenciasAdaptador,
  destino: URL,
  token: string,
  contexto: ContextoPublicacion,
  plataforma: string,
): Promise<void> {
  const { medio, senal } = contexto;
  const respuesta = await cliente.pedir("POST", destino, {
    cabeceras: {
      Authorization: `OAuth ${token}`,
      offset: "0",
      file_size: String(medio.tamano),
      "Content-Type": "application/octet-stream",
    },
    cuerpo: {
      flujo: () => medio.abrir(),
      tamano: medio.tamano,
      progreso: (enviados) => contexto.progreso(enviados, medio.tamano),
    },
    senal,
  });
  if (exigirCorrecta(respuesta, plataforma, "subir el video").success === false) {
    throw new Error(`${plataforma} rechazó el archivo.`);
  }
}

/** `GET /{id}?fields=id`: confirma que el token ve esa página o cuenta. */
export async function comprobarMeta(
  { lector, cliente, destinos }: DependenciasAdaptador,
  nombreId: "META_PAGE_ID" | "META_IG_USER_ID",
): Promise<Comprobacion> {
  const secretos: string[] = [];
  try {
    const token = credencial(lector, "META_PAGE_ACCESS_TOKEN", secretos);
    const id = credencial(lector, nombreId, secretos);
    secretos.push(id);
    const url = `${destinos.graph}/${versionGraph(lector)}/${encodeURIComponent(id)}?fields=id`;
    const respuesta = await cliente.pedir("GET", url, {
      cabeceras: { Authorization: `Bearer ${token}` },
      senal: AbortSignal.timeout(30_000),
    });
    exigirCorrecta(respuesta, "Meta", "comprobar el acceso");
    return { ok: true, mensaje: "Meta aceptó las credenciales." };
  } catch (error) {
    return { ok: false, mensaje: sinSecretos((error as Error).message, secretos) };
  }
}
