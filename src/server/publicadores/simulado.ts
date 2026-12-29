/** Publicadores falsos: avanzan y terminan según un guion, sin tocar la red (plan F4). */
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as esperar } from "node:timers/promises";
import type { Metricas } from "../../compartido/metricas.ts";
import type { Red } from "../../compartido/redes.ts";
import {
  ErrorPublicacion,
  type Publicador,
  type ResultadoPublicacion,
} from "../puertos/publicador.ts";

export type GuionSimulado = "exito" | "fallo" | "incierto" | "colgado";

const AVANCES = 4;
export const PAUSA_SIMULADOR_MS = 250;

function resultado(red: Red, id: string, programaPorApi: boolean): ResultadoPublicacion {
  const url = `https://simulador.invalid/${red}/${id}`;
  const nota = "Simulado: no se subió nada.";
  if (red === "youtube") return { estado: "programado", idRemoto: id, url, nota };
  if (red === "facebook") return { estado: "programado", idRemoto: id, url: null, nota };
  if (programaPorApi) return { estado: "programado", idRemoto: id, url: null, nota };
  if (red === "instagram") return { estado: "publicado", idRemoto: id, url, nota };
  return {
    estado: "aprobado",
    idRemoto: id,
    url: null,
    nota: "Simulado: en el buzón de TikTok no hay nada.",
  };
}

/** Cifras inventadas que crecen con cada lectura: dan datos a la interfaz y a las pruebas. */
function metricasSimuladas(id: string, lectura: number): Metricas {
  const base = ([...id].reduce((suma, c) => suma + c.charCodeAt(0), 0) % 40) + 20;
  const por = (factor: number) => Math.floor(base * factor * lectura);
  return {
    vistas: por(10),
    alcance: por(8),
    impresiones: por(12),
    meGusta: por(1),
    comentarios: por(0.1),
    compartidos: por(0.12),
    guardados: por(0.16),
  };
}

export function crearSimulado(
  red: Red,
  simular: Publicador["simular"],
  guion: GuionSimulado = "exito",
  pausaMs: number = PAUSA_SIMULADOR_MS,
  /** Instagram y TikTok vía Zernio: quedan programados, sin consulta de estado. */
  programaPorApi = false,
): Publicador {
  const lecturas = new Map<string, number>();
  return {
    red,
    ...(programaPorApi ? { programa: true } : {}),
    async metricas(idRemoto) {
      const lectura = (lecturas.get(idRemoto) ?? 0) + 1;
      lecturas.set(idRemoto, lectura);
      return { estado: "ok", metricas: metricasSimuladas(idRemoto, lectura) };
    },
    faltantes: () => [],
    simular,
    async publicar(_episodio, contexto) {
      const { senal, medio } = contexto;
      for (let avance = 1; avance <= AVANCES; avance += 1) {
        await esperar(pausaMs, undefined, { signal: senal });
        contexto.progreso(Math.floor((medio.tamano * avance) / AVANCES), medio.tamano);
      }
      if (guion === "fallo") {
        throw new ErrorPublicacion("seguro", "Fallo simulado antes de subir.");
      }
      const id = `sim-${red}-${randomUUID().slice(0, 8)}`;
      await contexto.puntoSinRetorno(id);
      if (guion === "incierto") {
        throw new ErrorPublicacion("incierto", "Fallo simulado después de subir.", id);
      }
      if (guion === "colgado") {
        if (!senal.aborted) await once(senal, "abort");
        throw new ErrorPublicacion("incierto", "La subida simulada se interrumpió.", id);
      }
      return resultado(red, id, programaPorApi);
    },
    comprobar: async () => null,
  };
}
