/** Validación de entrada compartida por las rutas. */
import type { z } from "zod";
import { esquemaIdEpisodio } from "../../compartido/esquemas.ts";
import { noExisteEntrante } from "../casos/entrantes.ts";
import { noExisteEpisodio } from "../casos/episodios.ts";
import { ErrorDominio } from "../dominio/errores.ts";

declare module "fastify" {
  interface FastifyRequest {
    /** Lo rellena el control de sesión en `/api` y `/media`. */
    usuario: string;
  }
}

export function validar<E extends z.ZodType>(esquema: E, valor: unknown): z.infer<E> {
  const leido = esquema.safeParse(valor);
  if (!leido.success) {
    const problemas = leido.error.issues.map((p) => ({
      campo: p.path.join("."),
      mensaje: p.message,
    }));
    throw new ErrorDominio("datos_invalidos", "Los datos enviados no son válidos.", problemas);
  }
  return leido.data;
}

export function idDeEpisodio(parametros: unknown): string {
  const leido = esquemaIdEpisodio.safeParse((parametros as { id?: unknown }).id);
  if (!leido.success) throw noExisteEpisodio();
  return leido.data;
}

export function idDeEntrante(parametros: unknown): string {
  const leido = esquemaIdEpisodio.safeParse((parametros as { id?: unknown }).id);
  if (!leido.success) throw noExisteEntrante();
  return leido.data;
}
