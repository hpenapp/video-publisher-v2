/** SHA-256 de medios con caché por (ruta, mtime, tamaño) (plan §4.2). */
import { createHash } from "node:crypto";
import type { Almacen } from "../puertos/almacen.ts";
import type { AlmacenMedios } from "../puertos/medios.ts";

export interface ServicioHashes {
  /**
   * `null` si el archivo no existe. Antes de aprobar y de publicar se pide `sinCache`.
   * No se puede llamar desde dentro de una transacción: el hash se calcula fuera.
   */
  hashArchivo(ruta: string, opciones?: { sinCache?: boolean }): Promise<string | null>;
}

/** Lee el archivo entero, sin caché ni escrituras. */
export async function sha256DeMedio(medios: AlmacenMedios, ruta: string): Promise<string | null> {
  if (!(await medios.info(ruta))) return null;
  const resumen = createHash("sha256");
  for await (const trozo of await medios.abrir(ruta)) resumen.update(trozo as Buffer);
  return resumen.digest("hex");
}

export function crearServicioHashes(medios: AlmacenMedios, almacen: Almacen): ServicioHashes {
  return {
    async hashArchivo(ruta, { sinCache = false } = {}) {
      const antes = await medios.info(ruta);
      if (!antes) return null;
      if (!sinCache) {
        const guardado = await almacen.leer((tx) => tx.hashes.leer(ruta));
        if (guardado?.mtimeNs === antes.mtimeNs && guardado.tamano === antes.tamano) {
          return guardado.sha256;
        }
      }
      const sha256 = await sha256DeMedio(medios, ruta);
      if (sha256 === null) return null;
      // Si el archivo cambió mientras se leía, no se guarda en la caché.
      const despues = await medios.info(ruta);
      if (despues?.mtimeNs === antes.mtimeNs && despues.tamano === antes.tamano) {
        const { mtimeNs, tamano } = antes;
        await almacen.transaccion((tx) => tx.hashes.guardar(ruta, { mtimeNs, tamano, sha256 }));
      }
      return sha256;
    },
  };
}
