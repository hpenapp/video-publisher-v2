/** Puerto de archivos de video y portada (plan §5.3). Solo lectura. */
import type { Readable } from "node:stream";

export type TipoMedio = "video/mp4" | "image/png";

export interface InfoMedio {
  tamano: number;
  mtimeNs: string;
  tipo: TipoMedio;
}

export interface ListaMedios {
  videos: { ruta: string; slug: string; version: number }[];
  portadas: { ruta: string }[];
}

export interface AlmacenMedios {
  /** `null` si no existe; lanza `RutaProhibida` si la ruta no está permitida. */
  info(ruta: string): Promise<InfoMedio | null>;
  /** `fin` inclusivo. */
  abrir(ruta: string, rango?: { inicio: number; fin: number }): Promise<Readable>;
  listar(): Promise<ListaMedios>;
  /** Carpetas `out/<NNN-slug>/`, en orden numérico. */
  carpetasSalida(): Promise<string[]>;
  /** `publicacion.md` de una de esas carpetas; `null` si no existe. */
  leerPublicacion(carpeta: string): Promise<string | null>;
}

/** Lo que se ofrece para episodios nuevos: solo `out/`. */
export function soloSalida({ videos, portadas }: ListaMedios): ListaMedios {
  return {
    videos: videos.filter((v) => v.ruta.startsWith("out/")),
    portadas: portadas.filter((p) => p.ruta.startsWith("out/")),
  };
}

/**
 * Forma de una ruta de medio: relativa con «/», `.mp4` o `.png`, dentro de `projects/` o en
 * `out/<carpeta>/<archivo>`. No mira el disco: los enlaces que salen de la raíz los comprueba
 * cada implementación.
 */
export function esRutaDeMedio(ruta: string): boolean {
  // `\`, `:` y NUL cubren rutas de Windows, unidades y flujos alternativos.
  if (ruta.includes("\\") || ruta.includes(":") || ruta.includes("\0")) return false;
  const partes = ruta.split("/");
  // Windows ignora puntos y espacios finales: «.. » equivaldría a «..».
  if (partes.some((parte) => parte === "" || /[. ]$/.test(parte))) return false;
  if (!/\.(mp4|png)$/i.test(ruta)) return false;
  return partes[0] === "projects" ? partes.length > 1 : partes[0] === "out" && partes.length === 3;
}

/** `001-leon` → número 1 y nombre `leon`; `null` si la carpeta no empieza con un número válido. */
export function carpetaNumerada(carpeta: string): { numero: number; nombre: string } | null {
  const [, prefijo, nombre] = /^(\d+)-(.+)$/.exec(carpeta) ?? [];
  const numero = Number(prefijo);
  return nombre && Number.isSafeInteger(numero) && numero > 0 ? { numero, nombre } : null;
}

// `\2\3` es el nombre de la carpeta: solo una de las dos formas capturó.
const PATRON_VIDEO = /^(projects\/([^/]+)\/out|out\/([^/]+))\/\2\3-v(\d+)\.mp4$/;

/** Carpeta del episodio y versión de un video `<carpeta>-v<N>.mp4`. */
export function leerRutaVideo(ruta: string): { carpeta: string; version: number } | null {
  const [, carpeta, , , version] = PATRON_VIDEO.exec(ruta) ?? [];
  return carpeta ? { carpeta, version: Number(version) } : null;
}
