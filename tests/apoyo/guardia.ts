/**
 * Red de seguridad de las pruebas (plan §8). Al importarse:
 *  1. borra del entorno las credenciales y la configuración reales;
 *  2. bloquea toda conexión que no vaya a 127.0.0.1 o localhost.
 * Sirve como `setupFiles` de Vitest y como `node --import` en procesos hijos.
 */
import http from "node:http";
import https from "node:https";
import { syncBuiltinESMExports } from "node:module";
import net from "node:net";

const SENSIBLE = /^(YOUTUBE_|META_|TIKTOK_|ZERNIO_|VP_)|^CONTENT_CREATOR_ROOT$/i;
const PERMITIDOS = new Set(["127.0.0.1", "localhost"]);
const INSTALADA = Symbol.for("vp.guardia");

export class ErrorRedBloqueada extends Error {
  constructor(host: string) {
    super(`Guardia de pruebas: conexión bloqueada hacia «${host}».`);
    this.name = "ErrorRedBloqueada";
  }
}

export function esSensible(nombre: string): boolean {
  return SENSIBLE.test(nombre);
}

/** Copia del entorno sin nada sensible, para lanzar procesos hijos. */
export function entornoLimpio(
  origen: Record<string, string | undefined> = process.env,
): Record<string, string | undefined> {
  return Object.fromEntries(Object.entries(origen).filter(([nombre]) => !esSensible(nombre)));
}

function exigirLocal(host: string): void {
  if (!PERMITIDOS.has(host.toLowerCase())) throw new ErrorRedBloqueada(host);
}

interface Destino {
  host?: string | null;
  hostname?: string | null;
  path?: string | null;
  socketPath?: string | null;
}

/** Interpreta las formas de `connect`: (opciones), (puerto, host) y (ruta de canal). */
function revisarSocket(argumentos: unknown[]): void {
  // `net.connect` entrega a Socket.connect sus argumentos ya normalizados en un arreglo.
  const [primero, segundo] = Array.isArray(argumentos[0]) ? argumentos[0] : argumentos;
  if (typeof primero === "object" && primero !== null) {
    const opciones = primero as Destino;
    if (!opciones.path) exigirLocal(opciones.host || "localhost");
  } else if (typeof primero === "number" || /^\d+$/.test(String(primero))) {
    exigirLocal(typeof segundo === "string" ? segundo : "localhost");
  }
}

function revisarPeticion(argumentos: unknown[]): void {
  const [primero, segundo] = argumentos;
  let host = "localhost";
  let opciones = primero;
  if (typeof primero === "string" || primero instanceof URL) {
    host = new URL(primero).hostname;
    opciones = segundo;
  }
  if (typeof opciones === "object" && opciones !== null) {
    const destino = opciones as Destino;
    if (destino.socketPath) return;
    host = destino.hostname || destino.host || host;
  }
  exigirLocal(host);
}

type Funcion = (this: unknown, ...argumentos: unknown[]) => unknown;

function vigilar<T extends object>(
  objeto: T,
  nombre: keyof T,
  revisar: (argumentos: unknown[]) => void,
): void {
  const original = objeto[nombre] as Funcion;
  const vigilada: Funcion = function (...argumentos) {
    revisar(argumentos);
    return original.apply(this, argumentos);
  };
  objeto[nombre] = vigilada as T[keyof T];
}

function instalar(): void {
  for (const nombre of Object.keys(process.env)) {
    if (esSensible(nombre)) delete process.env[nombre];
  }

  const global = globalThis as { [INSTALADA]?: boolean };
  if (global[INSTALADA]) return;
  global[INSTALADA] = true;

  // El prototipo del socket es el paso obligado de http, https, tls y fetch.
  vigilar(net.Socket.prototype, "connect", revisarSocket);
  vigilar(net, "connect", revisarSocket);
  vigilar(net, "createConnection", revisarSocket);
  for (const modulo of [http, https]) {
    vigilar(modulo, "request", revisarPeticion);
    vigilar(modulo, "get", revisarPeticion);
  }
  syncBuiltinESMExports();

  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (entrada, opciones) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada));
    if (url.protocol !== "data:" && url.protocol !== "blob:") exigirLocal(url.hostname);
    return fetchOriginal(entrada, opciones);
  };
}

instalar();
