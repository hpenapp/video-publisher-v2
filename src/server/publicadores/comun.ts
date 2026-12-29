/** Lo que comparten los adaptadores: respuestas, clasificación de fallos y simulación. */
import type { Red } from "../../compartido/redes.ts";
import type { Episodio } from "../../compartido/tipos.ts";
import { motivoDeFecha } from "../dominio/elegibilidad.ts";
import type { LectorEntorno, VariablePlataforma } from "../puertos/entorno.ts";
import { esRutaDeMedio } from "../puertos/medios.ts";
import {
  type ContextoPublicacion,
  ErrorPublicacion,
  type ResultadoPublicacion,
  type Simulacion,
} from "../puertos/publicador.ts";
import type { ClienteHttp, Destinos, Respuesta } from "./http.ts";

export interface DependenciasAdaptador {
  lector: LectorEntorno;
  cliente: ClienteHttp;
  destinos: Destinos;
}

export type Json = Record<string, unknown>;

export function objeto(valor: unknown): Json {
  return valor !== null && typeof valor === "object" && !Array.isArray(valor)
    ? (valor as Json)
    : {};
}

export function leerJson(respuesta: Respuesta): Json {
  try {
    return objeto(JSON.parse(respuesta.texto));
  } catch {
    return {};
  }
}

export const cadena = (valor: unknown): string | null =>
  typeof valor === "string" && valor !== "" ? valor : null;

export const correcta = (respuesta: Respuesta) => respuesta.estado >= 200 && respuesta.estado < 300;

/** Solo los campos de error conocidos: el cuerpo entero podría repetir credenciales. */
function detalle(respuesta: Respuesta): string {
  const cuerpo = leerJson(respuesta);
  const error = objeto(cuerpo.error);
  return (
    cadena(error.message) ??
    cadena(cuerpo.error_description) ??
    cadena(error.code) ??
    cadena(cuerpo.error) ??
    cadena(cuerpo.message) ??
    ""
  );
}

export function motivo(plataforma: string, paso: string, respuesta: Respuesta): string {
  const extra = detalle(respuesta);
  return `${plataforma} respondió ${respuesta.estado} al ${paso}${extra ? `: ${extra}` : "."}`;
}

export function exigirCorrecta(respuesta: Respuesta, plataforma: string, paso: string): Json {
  if (!correcta(respuesta)) throw new Error(motivo(plataforma, paso, respuesta));
  return leerJson(respuesta);
}

export const formulario = (campos: Record<string, string>) => ({
  cabeceras: { "Content-Type": "application/x-www-form-urlencoded" },
  cuerpo: { texto: new URLSearchParams(campos).toString() },
});

/** Quita las credenciales conocidas y las URL; recorta al final para no partir un secreto. */
export function sinSecretos(texto: string, secretos: readonly string[]): string {
  return secretos
    .filter((secreto) => secreto.length > 3)
    .toSorted((a, b) => b.length - a.length)
    .reduce((limpio, secreto) => limpio.replaceAll(secreto, "***"), texto)
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[url]")
    .slice(0, 300);
}

/** Credencial obligatoria; se anota para taparla en los mensajes. */
export function credencial(
  lector: LectorEntorno,
  nombre: VariablePlataforma,
  secretos: string[],
): string {
  const valor = lector.leer(nombre);
  if (valor === undefined) throw new Error(`Falta la variable ${nombre}.`);
  if (/TOKEN|SECRET/.test(nombre)) secretos.push(valor, encodeURIComponent(valor));
  return valor;
}

/**
 * Ejecuta la subida y clasifica cualquier fallo: antes del punto sin retorno es `seguro`;
 * después, `incierto`, salvo que el adaptador declare otra cosa (solo el 4xx de YouTube).
 */
export async function publicarClasificado(
  contexto: ContextoPublicacion,
  pasos: (
    punto: (idRemoto?: string) => Promise<void>,
    secretos: string[],
  ) => Promise<ResultadoPublicacion>,
): Promise<ResultadoPublicacion> {
  const secretos: string[] = [];
  let alcanzado = false;
  let idRemoto: string | undefined;
  const punto = async (id?: string) => {
    // Si no se pudo persistir, esto lanza y la petición irreversible no llega a salir.
    await contexto.puntoSinRetorno(id);
    alcanzado = true;
    idRemoto = id;
  };
  try {
    return await pasos(punto, secretos);
  } catch (error) {
    const mensaje = sinSecretos(error instanceof Error ? error.message : String(error), secretos);
    const tipo = error instanceof ErrorPublicacion ? error.tipo : alcanzado ? "incierto" : "seguro";
    throw new ErrorPublicacion(tipo, mensaje, idRemoto);
  }
}

export const CREDENCIALES_PRESENTES = "Credenciales presentes.";

export function simulacion(
  episodio: Episodio,
  red: Red,
  ahora: Date,
  faltan: readonly string[],
  datos: { programa: boolean; payload: Json; pendientes: string[] },
): Simulacion {
  const fecha = motivoDeFecha(episodio, red, ahora, datos.programa);
  const checks = [
    { ok: fecha === null, texto: fecha ?? "La fecha es válida para esta red." },
    {
      ok: faltan.length === 0,
      texto:
        faltan.length === 0 ? CREDENCIALES_PRESENTES : `Faltan variables: ${faltan.join(", ")}`,
    },
  ];
  return {
    red,
    listo: checks.every((check) => check.ok),
    programaEnPlataforma: datos.programa,
    payload: {
      ...datos.payload,
      archivo: esRutaDeMedio(episodio.video) ? episodio.video : "",
    },
    checks,
    pendientesManuales: datos.pendientes,
  };
}
