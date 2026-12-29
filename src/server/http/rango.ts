/** Cabecera `Range` de un solo tramo (RFC 9110 §14). */
export interface Rango {
  inicio: number;
  /** Inclusivo. */
  fin: number;
}

/**
 * `null`: se envía el archivo completo (sin cabecera, mal formada o con varios tramos).
 * `"insatisfacible"`: corresponde un 416.
 */
export function leerRango(
  cabecera: string | undefined,
  tamano: number,
): Rango | "insatisfacible" | null {
  const partes = /^bytes=(\d*)-(\d*)$/.exec(cabecera?.trim() ?? "");
  if (!partes) return null;
  const [, desde = "", hasta = ""] = partes;
  if (desde === "") {
    if (hasta === "") return null;
    // Sufijo: los últimos N bytes.
    const cuantos = Number(hasta);
    if (cuantos === 0 || tamano === 0) return "insatisfacible";
    return { inicio: Math.max(0, tamano - cuantos), fin: tamano - 1 };
  }
  const inicio = Number(desde);
  const fin = hasta === "" ? tamano - 1 : Number(hasta);
  if (hasta !== "" && fin < inicio) return null;
  if (inicio >= tamano) return "insatisfacible";
  return { inicio, fin: Math.min(fin, tamano - 1) };
}
