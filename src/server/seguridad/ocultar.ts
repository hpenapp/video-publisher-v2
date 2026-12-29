/**
 * Borra secretos de cualquier texto o dato antes de mostrarlo o guardarlo (plan §7.1).
 * Recibe el entorno: este módulo no lee `process.env`.
 */
type Entorno = Record<string, string | undefined>;

const MARCA = "***";
const NOMBRE_PROPIO = /^(YOUTUBE_|META_|TIKTOK_|ZERNIO_|VP_)/i;
const NOMBRE_SECRETO = /TOKEN|SECRET|CLAVE|API_KEY/i;
const PARAMETROS = "access_token|refresh_token|client_secret|upload_token|upload_id";
const CLAVE_SENSIBLE = new RegExp(`^(${PARAMETROS}|authorization)$`, "i");

const PATRONES: readonly [RegExp, string][] = [
  // En URL o formulario: nombre=valor.
  [new RegExp(`((?:${PARAMETROS})(?:=|%3D))(?:(?!%26)[^&\\s"'<>\\\\])+`, "gi"), `$1${MARCA}`],
  // En JSON, también si va escapado dentro de otra cadena.
  [
    new RegExp(`((?:${PARAMETROS})\\\\*["']?\\s*:\\s*\\\\*["'])[^"'\\\\\\r\\n]+`, "gi"),
    `$1${MARCA}`,
  ],
  // Cabecera Authorization: se tapa todo su valor.
  [/(authorization\\*["']?\s*[:=]\s*\\*["']?)[^"'\\\r\n]+/gi, `$1${MARCA}`],
  // Cabecera como par en un arreglo: ["Authorization","…"].
  [/(authorization\\*["']\s*,\s*\\*["'])[^"'\\\r\n]+/gi, `$1${MARCA}`],
  [/\b(Bearer|OAuth)\s+(?=[A-Za-z0-9._~+/|=-]*\d)[A-Za-z0-9._~+/|=-]{8,}/g, `$1 ${MARCA}`],
];

function formasSecretas(entorno: Entorno): string[] {
  const formas = new Set<string>();
  for (const [nombre, valor] of Object.entries(entorno)) {
    if (!valor || valor.length <= 5) continue;
    if (!NOMBRE_PROPIO.test(nombre) || !NOMBRE_SECRETO.test(nombre)) continue;
    formas.add(valor);
    formas.add(JSON.stringify(valor).slice(1, -1));
    const codificadas = [new URLSearchParams({ v: valor }).toString().slice(2)];
    if (valor.isWellFormed()) codificadas.push(encodeURIComponent(valor));
    for (const codificada of codificadas) {
      formas.add(codificada);
      // Hay quien escribe los escapes en minúscula: «%2f» en vez de «%2F».
      formas.add(codificada.replace(/%[0-9A-F]{2}/g, (hex) => hex.toLowerCase()));
    }
  }
  // Primero las más largas, por si una contiene a otra.
  return [...formas].sort((a, b) => b.length - a.length);
}

export function ocultar(texto: string, entorno: Entorno): string {
  let limpio = texto;
  for (const forma of formasSecretas(entorno)) limpio = limpio.replaceAll(forma, MARCA);
  for (const [patron, reemplazo] of PATRONES) limpio = limpio.replace(patron, reemplazo);
  return limpio;
}

/** Igual que `ocultar`, recorriendo objetos y arreglos. Devuelve una copia apta para JSON. */
export function ocultarDatos(datos: unknown, entorno: Entorno): unknown {
  const abiertos = new Set<object>();
  const recorrer = (valor: unknown): unknown => {
    if (typeof valor === "string") return ocultar(valor, entorno);
    if (valor === null || typeof valor !== "object") return valor;
    if (valor instanceof Date) return valor.toISOString();
    if (abiertos.has(valor)) return "[circular]";
    abiertos.add(valor);
    let copia: unknown;
    if (Array.isArray(valor)) {
      copia = valor.map(recorrer);
    } else {
      const entradas: [string, unknown][] = Object.entries(valor);
      if (valor instanceof Error) {
        entradas.push(["name", valor.name], ["message", valor.message], ["stack", valor.stack]);
        if (valor.cause !== undefined) entradas.push(["cause", valor.cause]);
      }
      copia = Object.fromEntries(
        entradas.map(([clave, contenido]) => [
          clave,
          CLAVE_SENSIBLE.test(clave) ? MARCA : recorrer(contenido),
        ]),
      );
    }
    abiertos.delete(valor);
    return copia;
  };
  return recorrer(datos);
}
