/** Quita rutas absolutas de los textos que salen por HTTP (plan §6). */
const RUTAS: readonly RegExp[] = [
  // Unidad de Windows. La letra aislada evita confundirla con «https://».
  /(?<![A-Za-z])[A-Za-z]:[\\/][^"'«»<>|\r\n]*/g,
  // Recurso de red (UNC).
  /\\\\[A-Za-z0-9?.][^"'«»<>|\r\n]*/g,
  // Rutas de Unix habituales.
  /(?<![\w.:/-])\/(?:home|Users|tmp|var|etc|mnt|opt|root|srv)\/[^"'«»<>|\r\n]*/g,
];

export function sinRutas(texto: string): string {
  return RUTAS.reduce((limpio, patron) => limpio.replace(patron, "[ruta]"), texto);
}

export function sinRutasEnDatos(datos: unknown): unknown {
  if (typeof datos === "string") return sinRutas(datos);
  if (Array.isArray(datos)) return datos.map(sinRutasEnDatos);
  if (datos === null || typeof datos !== "object") return datos;
  return Object.fromEntries(
    Object.entries(datos).map(([clave, valor]) => [sinRutas(clave), sinRutasEnDatos(valor)]),
  );
}
