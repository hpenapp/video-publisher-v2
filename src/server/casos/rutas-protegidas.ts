/** Impide escribir dentro de `content-creator` o de la app v1 (plan §0.1 y §5.5). */
import { lstat, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ErrorDominio } from "../dominio/errores.ts";

const REPO_V1 = fileURLToPath(new URL("../../../../video-publisher", import.meta.url));

/** El contenido y la app v1: la hermana del repositorio y la hermana del contenido. */
export function carpetasProtegidas(raizContenido: string): string[] {
  return [raizContenido, REPO_V1, path.resolve(raizContenido, "..", "video-publisher")];
}

function noExiste(error: unknown): boolean {
  const codigo = (error as NodeJS.ErrnoException).code;
  return codigo === "ENOENT" || codigo === "ENOTDIR";
}

async function identidad(ruta: string): Promise<string | null> {
  try {
    const { dev, ino } = await stat(ruta, { bigint: true });
    return `${dev}:${ino}`;
  } catch (error) {
    if (noExiste(error)) return null;
    throw error;
  }
}

/**
 * Ruta con las junctions y los enlaces resueltos: se resuelve el ancestro existente más profundo
 * y se le añade lo que aún no existe. Un enlace colgante se rechaza: no se sabe adónde escribiría.
 */
async function rutaReal(ruta: string): Promise<string> {
  const resto: string[] = [];
  for (let actual = path.resolve(ruta); ; actual = path.dirname(actual)) {
    try {
      return path.join(await realpath(actual), ...resto);
    } catch (error) {
      if (!noExiste(error)) throw error;
    }
    const enlace = await lstat(actual).then(
      (datos) => datos.isSymbolicLink(),
      () => false,
    );
    if (enlace) {
      throw new ErrorDominio("ruta_prohibida", `«${actual}» es un enlace roto: no se escribe ahí.`);
    }
    if (path.dirname(actual) === actual) return path.resolve(ruta);
    resto.unshift(path.basename(actual));
  }
}

function contiene(raiz: string, destino: string): boolean {
  const relativa = path.relative(raiz, destino);
  const fuera = relativa === ".." || relativa.startsWith(`..${path.sep}`);
  return !fuera && !path.isAbsolute(relativa);
}

/**
 * ¿`destino` es `raiz` o está dentro? Compara las rutas escritas y las reales y, además, la
 * identidad de cada ancestro real, para que no engañen enlaces, junctions ni rutas alternativas.
 */
export async function estaDentro(destino: string, raiz: string): Promise<boolean> {
  if (contiene(path.resolve(raiz), path.resolve(destino))) return true;
  const real = await rutaReal(destino);
  if (contiene(await rutaReal(raiz), real)) return true;

  const buscada = await identidad(raiz);
  if (buscada === null) return false;
  for (let actual = real; ; actual = path.dirname(actual)) {
    if ((await identidad(actual)) === buscada) return true;
    if (path.dirname(actual) === actual) return false;
  }
}

export async function exigirFuera(destino: string, protegidas: readonly string[]): Promise<void> {
  for (const raiz of protegidas) {
    if (await estaDentro(destino, raiz)) {
      throw new ErrorDominio(
        "ruta_prohibida",
        `No se escribe dentro de «${path.resolve(raiz)}»: es de solo lectura.`,
      );
    }
  }
}
