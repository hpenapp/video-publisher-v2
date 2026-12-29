/** Lee `out/<NNN-slug>/publicacion.md`, el texto que content-creator deja junto al video. */
import { esFechaHora } from "../../compartido/fechas.ts";
import { NOMBRES_RED, REDES, type Red } from "../../compartido/redes.ts";
import { ErrorDominio } from "./errores.ts";

export interface TextoRed {
  titulo: string | null;
  texto: string;
  hashtags: string[];
}

export interface Publicable {
  /** `null`: se usa la fecha propuesta. */
  fechaHora: string | null;
  madeForKids: boolean;
  aiDisclosure: boolean;
  /** El archivo dice, fuera de los textos de las redes, que ya se publicó o no hay que subirlo. */
  yaPublicado: boolean;
  redes: Record<Red, TextoRed>;
}

const mal = (mensaje: string) => new ErrorDominio("datos_invalidos", mensaje);

/** Líneas antes de la primera sección y las líneas de cada `## Sección`. */
function partir(contenido: string) {
  const cabecera: string[] = [];
  const secciones = new Map<string, string[]>();
  let actual = cabecera;
  for (const linea of contenido.replace(/^\uFEFF/, "").split(/\r?\n/)) {
    const titulo = /^##\s+(.+?)\s*$/.exec(linea)?.[1];
    if (titulo === undefined) {
      actual.push(linea);
      continue;
    }
    const nombre = titulo.toLowerCase();
    if (secciones.has(nombre)) throw mal(`La sección «${titulo}» está repetida.`);
    actual = [];
    secciones.set(nombre, actual);
  }
  return { cabecera, secciones };
}

/** `- Nombre: valor` de la cabecera. */
function vinieta(cabecera: readonly string[], nombre: string): string | null {
  const patron = new RegExp(`^[-*]\\s*${nombre}\\s*:\\s*(.*)$`, "i");
  for (const linea of cabecera) {
    const valor = patron.exec(linea)?.[1];
    if (valor !== undefined) return valor.trim();
  }
  return null;
}

/** «sí» o «no», con una aclaración opcional detrás. */
function siNo(cabecera: readonly string[], nombre: string): boolean | null {
  const valor = vinieta(cabecera, nombre);
  if (valor === null) return null;
  if (/^s[ií](?![\p{L}\p{N}])/iu.test(valor)) return true;
  if (/^no(?![\p{L}\p{N}])/iu.test(valor)) return false;
  throw mal(`«${nombre}» debe ser «sí» o «no».`);
}

/**
 * Solo «Confirmado: sí», tal cual, mete la carpeta en la cola. «no» o nada la dejan fuera; cualquier
 * otra cosa se reporta para que no pase inadvertida.
 */
export function estaConfirmada(contenido: string): boolean {
  const valor = vinieta(partir(contenido).cabecera, "Confirmado")?.normalize("NFC");
  if (valor === "sí") return true;
  if (valor === undefined || /^(no(?![\p{L}\p{N}])|$)/iu.test(valor)) return false;
  throw mal("Para confirmar escribe exactamente «- Confirmado: sí».");
}

const YA_PUBLICADO =
  /ya\s+(se\s+)?(publicad[oa]|publicó|programad[oa]|programó)|no\s+volver\s+a\s+subir/i;
const DE_RED = new Set(REDES.map((red) => NOMBRES_RED[red].toLowerCase()));

function campos(lineas: readonly string[]): Map<string, string> {
  const leidos = new Map<string, string[]>();
  let actual: string[] | undefined;
  for (const linea of lineas) {
    const marca = /^\*\*(Título|Descripción|Texto|Hashtags):\*\*\s*(.*)$/.exec(linea);
    if (marca) {
      actual = [marca[2] ?? ""];
      leidos.set(marca[1] as string, actual);
    } else {
      actual?.push(linea);
    }
  }
  return new Map([...leidos].map(([nombre, valor]) => [nombre, valor.join("\n").trim()]));
}

function textoDeRed(secciones: ReadonlyMap<string, string[]>, red: Red): TextoRed {
  const nombre = NOMBRES_RED[red];
  const lineas = secciones.get(nombre.toLowerCase());
  if (!lineas) throw mal(`Falta la sección «## ${nombre}».`);
  const leidos = campos(lineas);
  const exigir = (campo: string) => {
    const valor = leidos.get(campo);
    if (!valor) throw mal(`Falta «**${campo}:**» en la sección ${nombre}.`);
    return valor;
  };
  return {
    titulo: red === "youtube" ? exigir("Título") : null,
    texto: exigir(red === "youtube" ? "Descripción" : "Texto"),
    hashtags: exigir("Hashtags").split(/\s+/),
  };
}

function leerSalida(valor: string | null): string | null {
  if (!valor) return null;
  const partes = /^(\d{4}-\d\d-\d\d) (\d\d:\d\d)(?:\s*\(.*\))?$/.exec(valor);
  const fechaHora = partes && `${partes[1]}T${partes[2]}:00-06:00`;
  if (!fechaHora || !esFechaHora(fechaHora)) {
    throw mal("«Salida» debe ser una fecha real con el formato AAAA-MM-DD HH:MM.");
  }
  return fechaHora;
}

/** `numero` es el de la carpeta: el encabezado debe decir el mismo. */
export function leerPublicable(contenido: string, numero: number): Publicable {
  const { cabecera, secciones } = partir(contenido);
  const encabezado = cabecera.map((l) => /^#\s+(\d+)\s*·/.exec(l)?.[1]).find(Boolean);
  if (encabezado === undefined) throw mal("Falta el encabezado «# <número> · Título».");
  if (Number(encabezado) !== numero) {
    throw mal(`El encabezado dice ${Number(encabezado)} y la carpeta es la ${numero}.`);
  }
  const exigir = (nombre: string) => {
    const valor = siNo(cabecera, nombre);
    if (valor === null) throw mal(`Falta la viñeta «${nombre}: sí/no».`);
    return valor;
  };
  return {
    fechaHora: leerSalida(vinieta(cabecera, "Salida")),
    madeForKids: exigir("Contenido para niños"),
    aiDisclosure: exigir("Etiqueta de IA"),
    yaPublicado: [cabecera, ...[...secciones].filter(([n]) => !DE_RED.has(n)).map(([, l]) => l)]
      .flat()
      .some((linea) => YA_PUBLICADO.test(linea)),
    redes: Object.fromEntries(REDES.map((red) => [red, textoDeRed(secciones, red)])) as Record<
      Red,
      TextoRed
    >,
  };
}
