/** Simular, publicar y consultar trabajos (plan §6). */
import type { FastifyInstance } from "fastify";
import {
  esquemaClaveIdempotencia,
  esquemaPublicar,
  esquemaSimular,
} from "../../compartido/esquemas.ts";
import type { CasosPublicar } from "../casos/publicar.ts";
import { ErrorDominio } from "../dominio/errores.ts";
import { idDeEpisodio, validar } from "./comun.ts";

function claveDe(cabecera: unknown): string {
  const leida = esquemaClaveIdempotencia.safeParse(cabecera);
  if (!leida.success) {
    throw new ErrorDominio("datos_invalidos", "Falta la cabecera Idempotency-Key (un UUID).");
  }
  return leida.data.toLowerCase();
}

export function rutasPublicacion(app: FastifyInstance, publicar: CasosPublicar): void {
  app.post("/api/episodios/:id/simular", async (req) =>
    publicar.simular(idDeEpisodio(req.params), validar(esquemaSimular, req.body), req.usuario),
  );

  app.post("/api/episodios/:id/publicar", async (req, reply) => {
    const resultado = await publicar.publicar(
      idDeEpisodio(req.params),
      validar(esquemaPublicar, req.body),
      claveDe(req.headers["idempotency-key"]),
    );
    reply.code(202);
    return resultado;
  });

  app.get("/api/trabajos", async (req) =>
    publicar.trabajos((req.query as { abiertos?: unknown }).abiertos === "1"),
  );
}
