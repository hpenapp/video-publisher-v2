/** Configuración visible, resumen, alertas, bitácora y descubrimiento. */
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { esquemaDescartarAlerta, esquemaIdEpisodio } from "../../compartido/esquemas.ts";
import { ZONA } from "../../compartido/fechas.ts";
import type { CasosAlertas } from "../casos/alertas.ts";
import {
  carpetaDe,
  primeroSalida,
  ultimasVersiones,
  versionNueva,
} from "../casos/versiones-video.ts";
import type { Config } from "../config.ts";
import { type Almacen, leerModo } from "../puertos/almacen.ts";
import { type AlmacenMedios, carpetaNumerada, soloSalida } from "../puertos/medios.ts";
import type { Reloj } from "../puertos/reloj.ts";
import { sinRutasEnDatos } from "../seguridad/sin-rutas.ts";
import { validar } from "./comun.ts";

const entero = z.coerce.number().int().positive();
const consultaBitacora = z.strictObject({
  cursor: entero.optional(),
  limite: entero.max(200).optional(),
  episodio: esquemaIdEpisodio.optional(),
  evento: z.string().min(1).optional(),
});

export interface DependenciasResumen {
  config: Config;
  almacen: Almacen;
  medios: AlmacenMedios;
  alertas: CasosAlertas;
  reloj: Reloj;
}

export function rutasResumen(app: FastifyInstance, deps: DependenciasResumen): void {
  const { config, almacen, medios, alertas, reloj } = deps;

  app.get("/api/config", async () => ({
    modoPublicacion: config.publicacion,
    modo: await almacen.leer(leerModo),
    zona: ZONA,
  }));

  app.get("/api/resumen", () => alertas.resumen());

  app.post("/api/alertas/descartar", async (req, reply) => {
    const { clave } = validar(esquemaDescartarAlerta, req.body);
    await almacen.transaccion((tx) => tx.alertas.descartar(clave, reloj.ahora().toISOString()));
    return reply.code(204).send();
  });

  app.get("/api/bitacora", async (req) => {
    const { cursor, limite, episodio, evento } = validar(consultaBitacora, req.query);
    const pagina = await almacen.leer((tx) =>
      tx.bitacora.listar({ cursor, limite, episodioId: episodio, evento }),
    );
    // La bitácora de v1 puede traer rutas de este equipo.
    return {
      eventos: pagina.eventos.map((e) => ({ ...e, datos: sinRutasEnDatos(e.datos) })),
      siguiente: pagina.siguiente,
    };
  });

  app.get("/api/descubrimiento", async () => {
    // Lo nuevo sale solo de `out/`; las versiones, también de los episodios aún en `projects/`.
    const todo = await medios.listar();
    const { videos, portadas } = soloSalida(todo);
    const guardados = await almacen.leer((tx) => tx.episodios.listar());
    const ultimas = ultimasVersiones(todo.videos);
    const usadas = new Set(guardados.map((e) => carpetaDe(e.video)));
    // Un número ya usado no se puede crear otra vez, aunque su episodio siga en `projects/`.
    const numeros = new Set(guardados.map((e) => e.numero));
    return {
      videosNuevos: [...ultimasVersiones(videos)].flatMap(([carpeta, video]) =>
        usadas.has(carpeta) || numeros.has(carpetaNumerada(video.slug)?.numero ?? 0) ? [] : [video],
      ),
      // Primero las de `out/` y después las de `projects/`.
      versionesNuevas: primeroSalida(
        guardados.flatMap((episodio) => {
          const nueva = versionNueva(episodio.video, ultimas);
          return nueva ? [{ episodioId: episodio.id, ...nueva }] : [];
        }),
      ),
      portadas,
    };
  });
}
