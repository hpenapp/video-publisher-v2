/** Sesiones por contraseña (plan §7.4). Sin clave configurada, todo es del usuario `local`. */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Almacen } from "../puertos/almacen.ts";
import type { Reloj } from "../puertos/reloj.ts";
import type { ProveedorSesion } from "../puertos/sesion.ts";

export const COOKIE_SESION = "vp_sesion";
export const DURACION_SESION_S = 12 * 60 * 60;
export const OPCIONES_COOKIE = { httpOnly: true, sameSite: "strict", path: "/" } as const;

const USUARIO_LOCAL = "local";
const USUARIO_CON_CLAVE = "lan";

const sha256 = (valor: string) => createHash("sha256").update(valor, "utf8").digest();
const resumenDe = (token: string) => sha256(token).toString("hex");

export interface Sesiones extends ProveedorSesion {
  requerida: boolean;
  /** El token de la sesión nueva, o `null` si la clave no coincide. */
  iniciar(clave: string): Promise<string | null>;
  cerrar(token: string): Promise<void>;
}

export function crearSesiones(opciones: {
  clave: string | null;
  almacen: Almacen;
  reloj: Reloj;
}): Sesiones {
  const { clave, almacen, reloj } = opciones;
  return {
    requerida: clave !== null,

    async identificar({ cookies }) {
      if (clave === null) return { usuario: USUARIO_LOCAL };
      const token = cookies[COOKIE_SESION];
      if (!token) return null;
      const sesion = await almacen.leer((tx) => tx.sesiones.obtener(resumenDe(token)));
      if (!sesion || sesion.expiraEn <= reloj.ahora().toISOString()) return null;
      return { usuario: sesion.usuario };
    },

    async iniciar(intento) {
      // Se comparan los resúmenes: misma longitud y tiempo constante.
      if (clave === null || !timingSafeEqual(sha256(intento), sha256(clave))) return null;
      const token = randomBytes(32).toString("base64url");
      const ahora = reloj.ahora();
      await almacen.transaccion(async (tx) => {
        await tx.sesiones.purgar(ahora.toISOString());
        await tx.sesiones.crear({
          tokenSha256: resumenDe(token),
          usuario: USUARIO_CON_CLAVE,
          expiraEn: new Date(ahora.getTime() + DURACION_SESION_S * 1000).toISOString(),
        });
        await tx.bitacora.agregar({
          ts: ahora.toISOString(),
          evento: "sesion",
          origen: "v2",
          actor: USUARIO_CON_CLAVE,
          datos: { accion: "inicio" },
        });
      });
      return token;
    },

    async cerrar(token) {
      await almacen.transaccion((tx) => tx.sesiones.borrar(resumenDe(token)));
    },
  };
}
