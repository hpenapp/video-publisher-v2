/**
 * Precarga (`node --import`) para probar los comandos en un proceso hijo, después de la guardia.
 * La guardia borra la configuración heredada; aquí se apunta a la raíz temporal y, si no hay
 * una, se aborta: así un comando de prueba jamás cae en `../content-creator`.
 * También desvía el puerto de v1 (8787) a uno controlado por la prueba.
 */
import net from "node:net";
import os from "node:os";
import path from "node:path";

const { PRUEBA_RAIZ, PRUEBA_DATOS, PRUEBA_PUERTO_V1 } = process.env;

for (const carpeta of [PRUEBA_RAIZ, PRUEBA_DATOS]) {
  const relativa = carpeta && path.relative(os.tmpdir(), carpeta);
  if (!relativa || relativa.startsWith("..") || path.isAbsolute(relativa)) {
    throw new Error("Precarga de pruebas: faltan las carpetas temporales.");
  }
}
if (!PRUEBA_PUERTO_V1) throw new Error("Precarga de pruebas: falta el puerto de v1.");

process.env.CONTENT_CREATOR_ROOT = PRUEBA_RAIZ;
process.env.VP_DATOS = PRUEBA_DATOS;

const original = net.Socket.prototype.connect as (this: unknown, ...a: unknown[]) => net.Socket;
net.Socket.prototype.connect = function (this: net.Socket, ...argumentos: unknown[]) {
  // `net.connect` entrega aquí sus argumentos ya normalizados en un arreglo.
  const primero = Array.isArray(argumentos[0]) ? argumentos[0][0] : argumentos[0];
  const opciones = primero as { port?: number };
  if (opciones?.port === 8787) opciones.port = Number(PRUEBA_PUERTO_V1);
  return original.apply(this, argumentos);
} as typeof net.Socket.prototype.connect;
