/** «Sincronizar desde v1»: vista previa y aplicación (plan §5.4). */
import type { FastifyInstance } from "fastify";
import { esquemaImportar } from "../../compartido/esquemas.ts";
import {
  aplicar,
  hayEscrituras,
  leerOrigen,
  type PlanImportacion,
  planear,
} from "../casos/importar-v1.ts";
import { ErrorDominio } from "../dominio/errores.ts";
import type { Almacen } from "../puertos/almacen.ts";
import type { Reloj } from "../puertos/reloj.ts";
import { validar } from "./comun.ts";

/** Sin los datos de origen ni las escrituras internas. */
function resumirPlan(plan: PlanImportacion) {
  const { digest, nuevos, actualizados, sinCambios, conflictos, avisos } = plan;
  return {
    digest,
    nuevos,
    actualizados,
    sinCambios,
    conflictos,
    avisos,
    eventosNuevos: plan.eventosNuevos.length,
  };
}

export function rutasImportacion(
  app: FastifyInstance,
  deps: { raizContenido: string; almacen: Almacen; reloj: Reloj },
): void {
  const { raizContenido, almacen, reloj } = deps;
  const planActual = async () => {
    const origen = await leerOrigen(raizContenido);
    return almacen.leer((tx) => planear(origen, tx));
  };

  app.get("/api/importacion", async () => resumirPlan(await planActual()));

  app.post("/api/importacion", async (req) => {
    const { digest } = validar(esquemaImportar, req.body);
    // Se vuelve a leer `cola.json`: `aplicar` solo detecta los cambios hechos en v2.
    const plan = await planActual();
    if (plan.digest !== digest) {
      throw new ErrorDominio("plan_obsoleto", "Los datos cambiaron; vuelve a revisar el plan.");
    }
    if (!hayEscrituras(plan)) return { ...resumirPlan(plan), aplicado: false };
    await almacen.respaldar("antes-de-importar");
    return { ...resumirPlan(await aplicar(plan, almacen, reloj)), aplicado: true };
  });
}
