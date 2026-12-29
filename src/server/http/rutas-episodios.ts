/** Episodios y reprogramación (plan §6). */
import type { FastifyInstance } from "fastify";
import {
  esquemaAprobar,
  esquemaCrearEpisodio,
  esquemaEditarEpisodio,
  esquemaEliminarEpisodio,
  esquemaMarcar,
  esquemaRed,
  esquemaReprogramar,
  esquemaReprogramarSimular,
  esquemaRestablecer,
} from "../../compartido/esquemas.ts";
import type { Red } from "../../compartido/redes.ts";
import type { CasosEpisodios } from "../casos/episodios.ts";
import type { CasosReprogramar } from "../casos/reprogramar.ts";
import { ErrorDominio } from "../dominio/errores.ts";
import { idDeEpisodio, validar } from "./comun.ts";

function redDe(parametros: unknown): Red {
  const leida = esquemaRed.safeParse((parametros as { red?: unknown }).red);
  if (!leida.success) throw new ErrorDominio("no_encontrado", "No existe esa red.");
  return leida.data;
}

export function rutasEpisodios(
  app: FastifyInstance,
  episodios: CasosEpisodios,
  reprogramar: CasosReprogramar,
): void {
  app.get("/api/episodios", async () => ({ episodios: await episodios.listar() }));

  app.get("/api/episodios/:id", async (req) => episodios.obtener(idDeEpisodio(req.params)));

  app.post("/api/episodios", async (req, reply) => {
    const cuerpo = validar(esquemaCrearEpisodio, req.body);
    const vista = await episodios.crear(cuerpo, req.usuario);
    reply.code(201);
    return vista;
  });

  app.put("/api/episodios/:id", async (req) =>
    episodios.editar(
      idDeEpisodio(req.params),
      validar(esquemaEditarEpisodio, req.body),
      req.usuario,
    ),
  );

  app.post("/api/episodios/:id/aprobar", async (req) =>
    episodios.aprobar(idDeEpisodio(req.params), validar(esquemaAprobar, req.body), req.usuario),
  );

  app.post("/api/episodios/:id/redes/:red/marcar", async (req) =>
    episodios.marcar(
      idDeEpisodio(req.params),
      redDe(req.params),
      validar(esquemaMarcar, req.body),
      req.usuario,
    ),
  );

  app.post("/api/episodios/:id/redes/:red/restablecer", async (req) => {
    validar(esquemaRestablecer, req.body);
    return episodios.restablecer(idDeEpisodio(req.params), redDe(req.params), req.usuario);
  });

  app.post("/api/episodios/:id/eliminar", async (req) => {
    const id = idDeEpisodio(req.params);
    validar(esquemaEliminarEpisodio, req.body);
    return episodios.eliminar(id, req.usuario);
  });

  app.post("/api/reprogramar/simular", async (req) =>
    reprogramar.simular(validar(esquemaReprogramarSimular, req.body)),
  );

  app.post("/api/reprogramar", async (req) =>
    reprogramar.aplicar(validar(esquemaReprogramar, req.body), req.usuario),
  );
}
