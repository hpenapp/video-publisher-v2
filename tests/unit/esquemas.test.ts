import { describe, expect, it } from "vitest";
import {
  esquemaAprobar,
  esquemaCrearEpisodio,
  esquemaEditarEpisodio,
  esquemaIdEpisodio,
  esquemaReprogramar,
  esquemaRestablecer,
} from "../../src/compartido/esquemas.ts";

const fecha = "2030-01-15T15:00:00-06:00";

describe("esquemas de la API", () => {
  it("son estrictos: rechazan campos de más", () => {
    const cuerpo = { video: "projects/a/out/a-v1.mp4", portada: null, fechaHora: fecha };
    expect(esquemaCrearEpisodio.safeParse(cuerpo).success).toBe(true);
    expect(esquemaCrearEpisodio.safeParse({ ...cuerpo, extra: 1 }).success).toBe(false);
    expect(
      esquemaEditarEpisodio.safeParse({ version: 1, redes: { tiktok: { estado: "publicado" } } })
        .success,
    ).toBe(false);
    expect(esquemaEditarEpisodio.safeParse({ version: 1, redes: { twitter: {} } }).success).toBe(
      false,
    );
  });

  it("admite una edición parcial por red", () => {
    const cuerpo = { version: 2, redes: { facebook: { texto: "Hola", fechaHora: null } } };
    expect(esquemaEditarEpisodio.parse(cuerpo)).toEqual(cuerpo);
  });

  it("valida fecha, id, huella, confirmación y plan", () => {
    expect(esquemaEditarEpisodio.safeParse({ version: 1, fechaHora: "hoy" }).success).toBe(false);
    expect(esquemaIdEpisodio.safeParse("ep01-leones").success).toBe(true);
    expect(esquemaIdEpisodio.safeParse("ep1-../x").success).toBe(false);
    expect(esquemaAprobar.safeParse({ version: 1, huella: "x", textoDelSi: "sí" }).success).toBe(
      false,
    );
    expect(esquemaRestablecer.safeParse({ confirmado: false }).success).toBe(false);
    const plan = { ids: ["ep01-a"], modo: "desplazar", dias: -1 };
    expect(esquemaReprogramar.safeParse(plan).success).toBe(false);
    expect(esquemaReprogramar.safeParse({ ...plan, plan: "abc" }).success).toBe(true);
  });
});
