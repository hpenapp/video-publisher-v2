/** «Sincronizar con out/»: lleva a «Por revisar» los episodios confirmados que faltan. */
import type { FastifyInstance } from "fastify";
import { esquemaVacio } from "../../compartido/esquemas.ts";
import { type DependenciasLista, sincronizarLista } from "../casos/lista.ts";
import { validar } from "./comun.ts";

export function rutasLista(app: FastifyInstance, deps: DependenciasLista): void {
  app.post("/api/lista", async (req) => {
    validar(esquemaVacio, req.body);
    return sincronizarLista(deps, { aplicar: true });
  });
}
