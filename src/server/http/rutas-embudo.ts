/** Embudo de la fábrica y «Buscar ahora». */
import type { FastifyInstance } from "fastify";
import { esquemaVacio } from "../../compartido/esquemas.ts";
import type { Escaner } from "../casos/escaner.ts";
import { calcularEmbudo } from "../dominio/embudo.ts";
import type { Almacen } from "../puertos/almacen.ts";
import { validar } from "./comun.ts";

export function rutasEmbudo(
  app: FastifyInstance,
  deps: { almacen: Almacen; escaner: Escaner },
): void {
  const { almacen, escaner } = deps;

  app.get("/api/embudo", async () => {
    const { episodios, historial, entrantes } = await almacen.leer(async (tx) => ({
      episodios: await tx.episodios.listar(),
      entrantes: await tx.entrantes.listar(),
      historial: await tx.metricas.historial(),
    }));
    const medidas = new Set(historial.map((l) => `${l.episodioId}:${l.red}`));
    return {
      embudo: calcularEmbudo(
        episodios,
        medidas,
        entrantes.filter((e) => e.estado === "por_revisar").length,
      ),
      escaneo: escaner.ultimo(),
    };
  });

  /** «Buscar ahora»: lee content-creator (solo lectura) y trae lo nuevo. */
  app.post("/api/escaner/buscar", async (req) => {
    validar(esquemaVacio, req.body);
    return escaner.escanear();
  });
}
