/** Diagnóstico de conexiones y comprobación manual (plan §6). */
import type { FastifyInstance } from "fastify";
import { esquemaVacio } from "../../compartido/esquemas.ts";
import type { CasosConexiones } from "../casos/conexiones.ts";
import { validar } from "./comun.ts";

export function rutasConexiones(app: FastifyInstance, conexiones: CasosConexiones): void {
  app.get("/api/conexiones", async () => conexiones.listar());

  app.post("/api/conexiones/comprobar", async (req) => {
    validar(esquemaVacio, req.body);
    return conexiones.comprobar();
  });
}
