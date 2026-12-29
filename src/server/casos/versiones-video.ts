/** Versiones de video descubiertas en disco frente a la que usa cada episodio. */
import { carpetaNumerada, type ListaMedios, leerRutaVideo } from "../puertos/medios.ts";

export type Video = ListaMedios["videos"][number];

/** La carpeta completa: un `projects/<slug>` no se mezcla con un `out/<slug>`. */
export const carpetaDe = (ruta: string) => ruta.slice(0, ruta.lastIndexOf("/"));

/** Última versión descubierta de cada carpeta, en el orden de `listar()`. */
export function ultimasVersiones(videos: readonly Video[]): Map<string, Video> {
  // `listar()` ya entrega cada carpeta ordenada por versión.
  return new Map(videos.map((video) => [carpetaDe(video.ruta), video]));
}

export function versionNueva(ruta: string, ultimas: ReadonlyMap<string, Video>) {
  const actual = leerRutaVideo(ruta);
  const ultima = actual && ultimas.get(carpetaDe(ruta));
  return actual && ultima && ultima.version > actual.version
    ? { ...ultima, versionActual: actual.version }
    : null;
}

/** La portada que le corresponde a una carpeta de `out/`. */
export const portadaDeCarpeta = (carpeta: string) =>
  `out/${carpeta}/portada-${carpeta}-1080x1920.png`;

/** Lo último que hay en la carpeta de `out/` de un episodio. */
export interface UltimaSalida {
  video: string | null;
  portada: string | null;
}

/**
 * Lo más reciente de `out/` por número de episodio. Con dos carpetas del mismo número no se
 * elige ninguna.
 */
export function salidasPorNumero(
  carpetas: readonly string[],
  { videos, portadas }: ListaMedios,
): Map<number, UltimaSalida> {
  const ultimas = ultimasVersiones(videos);
  const hayPortada = new Set(portadas.map((p) => p.ruta));
  const porNumero = Map.groupBy(carpetas, (carpeta) => carpetaNumerada(carpeta)?.numero ?? 0);
  const salidas = new Map<number, UltimaSalida>();
  for (const [numero, [carpeta, ...otras]] of porNumero) {
    if (!carpeta || otras.length > 0) continue;
    const portada = portadaDeCarpeta(carpeta);
    salidas.set(numero, {
      video: ultimas.get(`out/${carpeta}`)?.ruta ?? null,
      portada: hayPortada.has(portada) ? portada : null,
    });
  }
  return salidas;
}

/** Orden estable: primero lo de `out/`; dentro de cada grupo se conserva el orden recibido. */
export function primeroSalida<T extends { ruta: string }>(elementos: readonly T[]): T[] {
  const deSalida = (e: T) => (e.ruta.startsWith("out/") ? 0 : 1);
  return elementos.toSorted((a, b) => deSalida(a) - deSalida(b));
}
