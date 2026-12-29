/** Composición compartida por los comandos de consola. */
import { existsSync } from "node:fs";
import path from "node:path";
import { abrirAlmacenSqlite, EN_MEMORIA } from "../almacen/sqlite.ts";
import { carpetasProtegidas, exigirFuera } from "../casos/rutas-protegidas.ts";
import { type Config, cargarConfig } from "../config.ts";
import type { Almacen } from "../puertos/almacen.ts";
import { ocultar } from "../seguridad/ocultar.ts";

export interface Contexto {
  config: Config;
  almacen: Almacen;
  /** `false`: todavía no hay base en disco. */
  baseExistia: boolean;
  dirRespaldos: string;
  /** Carpetas donde nunca se escribe. */
  protegidas: string[];
}

export const decir = (linea: string) => process.stdout.write(`${ocultar(linea, process.env)}\n`);

/** Con `escribe: false` y sin base previa se usa una en memoria: no se crea nada en disco. */
export async function conContexto(
  escribe: boolean,
  fn: (contexto: Contexto) => Promise<void>,
): Promise<void> {
  const config = cargarConfig(process.env);
  const protegidas = carpetasProtegidas(config.raizContenido);
  const dirRespaldos = path.join(config.rutaDatos, "respaldos");
  const archivo = path.join(config.rutaDatos, "video-publisher.sqlite");
  // Antes de abrir nada: tampoco por una junction intermedia.
  for (const destino of [config.rutaDatos, dirRespaldos, archivo]) {
    await exigirFuera(destino, protegidas);
  }
  const baseExistia = existsSync(archivo);
  const almacen = abrirAlmacenSqlite({
    ruta: escribe || baseExistia ? archivo : EN_MEMORIA,
    dirRespaldos,
    entorno: process.env,
  });
  try {
    await fn({ config, almacen, baseExistia, dirRespaldos, protegidas });
  } finally {
    await almacen.cerrar();
  }
}

export async function ejecutar(principal: () => Promise<void>): Promise<void> {
  try {
    await principal();
  } catch (error) {
    const mensaje = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${ocultar(`Error: ${mensaje}`, process.env)}\n`);
    process.exitCode = 1;
  }
}
