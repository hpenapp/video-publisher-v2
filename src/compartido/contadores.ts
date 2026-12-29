import { type Limite, REGLAS_RED, type Red, TITULO_YOUTUBE, type Unidad } from "./redes.ts";

export type CampoContado = "titulo" | "texto";

export interface Conteo {
  usados: number;
  maximo: number;
  unidad: Unidad;
  excede: boolean;
}

function bytesUtf8(valor: string): number {
  let total = 0;
  for (const caracter of valor) {
    const punto = caracter.codePointAt(0) ?? 0;
    total += punto < 0x80 ? 1 : punto < 0x800 ? 2 : punto < 0x10000 ? 3 : 4;
  }
  return total;
}

export function medir(valor: string, unidad: Unidad): number {
  if (unidad === "utf16") return valor.length;
  if (unidad === "bytes") return bytesUtf8(valor);
  return [...valor].length;
}

/** Texto tal como se envía a la plataforma. */
export function textoCompleto(red: Red, texto: string, hashtags: readonly string[]): string {
  if (hashtags.length === 0) return texto;
  return `${texto}${REGLAS_RED[red].union}${hashtags.join(" ")}`;
}

function aplicar(valor: string, limite: Limite): Conteo {
  const usados = medir(valor, limite.unidad);
  return {
    usados,
    maximo: limite.maximo,
    unidad: limite.unidad,
    excede: usados > limite.maximo,
  };
}

/**
 * Para `texto`, `valor` es el texto completo. Si la red tiene varios límites se devuelve
 * el más ajustado (el de mayor proporción usada; en empate, el último declarado).
 */
export function contar(red: Red, campo: CampoContado, valor: string): Conteo {
  if (campo === "titulo") {
    if (red !== "youtube") throw new Error("Solo YouTube tiene título.");
    return aplicar(valor, TITULO_YOUTUBE);
  }
  const [primero, ...resto] = REGLAS_RED[red].texto;
  let elegido = aplicar(valor, primero);
  for (const limite of resto) {
    const conteo = aplicar(valor, limite);
    if (conteo.usados / conteo.maximo >= elegido.usados / elegido.maximo) elegido = conteo;
  }
  return elegido;
}
