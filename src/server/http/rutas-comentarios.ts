/** Bandeja de comentarios: lista, marcar como leídos y responder (con confirmación). */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import {
  esquemaMarcarLeidos,
  esquemaRed,
  esquemaResponderComentario,
} from "../../compartido/esquemas.ts";
import type { CasosComentarios } from "../casos/comentarios.ts";
import { validar } from "./comun.ts";

const consulta = z.strictObject({
  episodio: z.string().min(1).max(100).optional(),
  red: esquemaRed.optional(),
  sinResponder: z.enum(["0", "1"]).optional(),
});
const parametros = z.strictObject({ id: z.string().min(3).max(200) });

export function rutasComentarios(app: FastifyInstance, comentarios: CasosComentarios): void {
  app.get("/api/comentarios", async (req) => {
    const { episodio, red, sinResponder } = validar(consulta, req.query);
    return comentarios.bandeja({ episodioId: episodio, red, sinResponder: sinResponder === "1" });
  });

  /** Ligero: lo consulta la navegación para el contador. */
  app.get("/api/comentarios/contadores", () => comentarios.contadores());

  app.post("/api/comentarios/leidos", async (req, reply) => {
    const { ids } = validar(esquemaMarcarLeidos, req.body);
    await comentarios.marcarLeidos(ids);
    return reply.code(204).send();
  });

  app.post("/api/comentarios/:id/responder", async (req) => {
    const { id } = validar(parametros, req.params);
    return comentarios.responder(id, validar(esquemaResponderComentario, req.body));
  });
}
