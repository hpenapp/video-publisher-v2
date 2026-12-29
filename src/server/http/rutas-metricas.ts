/** Analytics: panel por rango y mejores horas. Solo lectura. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { esquemaSincronizarExternos, esquemaVincularExterno } from "../../compartido/esquemas.ts";
import { REDES } from "../../compartido/redes.ts";
import type { CasosExternos } from "../casos/externos.ts";
import type { CasosMetricas } from "../casos/metricas.ts";
import { validar } from "./comun.ts";

const consultaPanel = z.strictObject({
  dias: z.coerce
    .number()
    .pipe(z.union([z.literal(7), z.literal(30), z.literal(90)]))
    .default(30),
});

const cuerpoActualizar = z.strictObject({ red: z.enum(REDES).optional() });

export function rutasMetricas(
  app: FastifyInstance,
  metricas: CasosMetricas,
  externos: CasosExternos,
): void {
  app.get("/api/metricas", async (req) => {
    const { dias } = validar(consultaPanel, req.query);
    return metricas.panel(dias);
  });

  app.post("/api/metricas/actualizar", async (req) => {
    const cuerpo = validar(cuerpoActualizar, req.body ?? {});
    return metricas.actualizar(cuerpo.red ? { red: cuerpo.red } : {}, AbortSignal.timeout(60_000));
  });

  app.get("/api/metricas/mejores-horas", async () => ({
    redes: await metricas.mejoresHoras(),
  }));

  app.get("/api/metricas/externos", async () => externos.listar(AbortSignal.timeout(30_000)));

  app.post("/api/metricas/externos/sincronizar", async (req) => {
    const cuerpo = validar(esquemaSincronizarExternos, req.body ?? {});
    return externos.sincronizar(cuerpo.red, AbortSignal.timeout(30_000));
  });

  app.post("/api/metricas/externos/vincular", async (req) => {
    const cuerpo = validar(esquemaVincularExterno, req.body);
    return externos.vincular(
      { ...cuerpo, actor: req.usuario || "local" },
      AbortSignal.timeout(60_000),
    );
  });
}
