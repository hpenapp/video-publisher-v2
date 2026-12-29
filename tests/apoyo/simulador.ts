/**
 * Precarga para `main.ts` en un proceso hijo, después de `servidor.ts`. El modo va fijo en
 * `simulador` y cualquier conexión saliente queda anunciada en la salida.
 */
import net from "node:net";

process.env.VP_PUBLICACION = "simulador";
if (process.env.PRUEBA_GUION) process.env.VP_SIMULADOR_GUION = process.env.PRUEBA_GUION;

const original = net.Socket.prototype.connect as (this: unknown, ...a: unknown[]) => net.Socket;
net.Socket.prototype.connect = function (this: net.Socket, ...argumentos: unknown[]) {
  process.stdout.write("CONEXION-SALIENTE\n");
  return original.apply(this, argumentos);
} as typeof net.Socket.prototype.connect;
