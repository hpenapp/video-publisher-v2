/** Bandeja «Por revisar»: listar, aceptar (uno o varios) y devolver con nota. */
import type { FastifyInstance } from "fastify";
import {
  esquemaAceptarEntrante,
  esquemaAceptarLote,
  esquemaDevolverEntrante,
} from "../../compartido/esquemas.ts";
import type { CasosEntrantes } from "../casos/entrantes.ts";
import { idDeEntrante, validar } from "./comun.ts";

export function rutasEntrantes(app: FastifyInstance, entrantes: CasosEntrantes): void {
  app.get("/api/entrantes", async () => entrantes.listar());

  app.post("/api/entrantes/aceptar-lote", async (req) =>
    entrantes.aceptarLote(validar(esquemaAceptarLote, req.body).ids),
  );

  app.post("/api/entrantes/:id/aceptar", async (req) =>
    entrantes.aceptar(idDeEntrante(req.params), validar(esquemaAceptarEntrante, req.body)),
  );

  app.post("/api/entrantes/:id/devolver", async (req) =>
    entrantes.devolver(idDeEntrante(req.params), validar(esquemaDevolverEntrante, req.body)),
  );
}
