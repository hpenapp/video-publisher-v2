/** `/api/salud` y `/api/sesion`: lo único público. */
import type { FastifyInstance } from "fastify";
import { esquemaSesion } from "../../compartido/esquemas.ts";
import { ErrorDominio } from "../dominio/errores.ts";
import {
  COOKIE_SESION,
  DURACION_SESION_S,
  OPCIONES_COOKIE,
  type Sesiones,
} from "../seguridad/sesiones.ts";
import { validar } from "./comun.ts";

export const INTENTOS_POR_MINUTO = 5;

export function rutasSesion(app: FastifyInstance, sesiones: Sesiones): void {
  app.get("/api/salud", async () => ({ ok: true }));

  app.get("/api/sesion", async (req) => ({
    requerida: sesiones.requerida,
    activa: (await sesiones.identificar(req)) !== null,
  }));

  app.post(
    "/api/sesion",
    { config: { rateLimit: { max: INTENTOS_POR_MINUTO, timeWindow: 60_000 } } },
    async (req, reply) => {
      const { clave } = validar(esquemaSesion, req.body);
      if (!sesiones.requerida) return { requerida: false, activa: true };
      const token = await sesiones.iniciar(clave);
      if (!token) throw new ErrorDominio("sin_sesion", "La contraseña no es correcta.");
      reply.setCookie(COOKIE_SESION, token, { ...OPCIONES_COOKIE, maxAge: DURACION_SESION_S });
      return { requerida: true, activa: true };
    },
  );

  app.delete("/api/sesion", async (req, reply) => {
    const token = req.cookies[COOKIE_SESION];
    if (token) await sesiones.cerrar(token);
    reply.clearCookie(COOKIE_SESION, OPCIONES_COOKIE);
    return { requerida: sesiones.requerida, activa: !sesiones.requerida };
  });
}
