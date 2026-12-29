import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EmbudoVista, ResultadoEscaneo } from "../../src/web/api/tipos.ts";
import { fraseDeEscaneo } from "../../src/web/panel/Embudo.tsx";
import { AHORA, crearEpisodio, fechaRelativa } from "../apoyo/fabricas.ts";
import { instalarServidorFalso, montar, vistaDe } from "./apoyo.tsx";

/** El Panel usa el reloj del navegador: se fija a «ahora» de las fábricas. */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
});
afterEach(() => {
  vi.useRealTimers();
});

const conteo = (
  importado: number,
  aprobado: number,
  programado: number,
  publicado: number,
  medido: number,
) => ({
  importado,
  aprobado,
  programado,
  publicado,
  medido,
});

const escaneo = (cambios: Partial<ResultadoEscaneo> = {}): ResultadoEscaneo => ({
  ts: "2030-01-10T18:00:00.000Z",
  estado: "ok",
  mensaje: null,
  nuevos: [],
  actualizados: [],
  conflictos: [],
  pendientes: [],
  videosSinEpisodio: [],
  versionesNuevas: [],
  ...cambios,
});

const vista = (cambios: Partial<EmbudoVista> = {}): EmbudoVista => ({
  embudo: {
    total: conteo(40, 30, 20, 8, 5),
    porRed: {
      youtube: conteo(10, 8, 6, 3, 2),
      tiktok: conteo(10, 8, 5, 2, 1),
      instagram: conteo(10, 7, 5, 2, 1),
      facebook: conteo(10, 7, 4, 1, 1),
    },
    episodios: 10,
    porRevisar: 3,
  },
  escaneo: null,
  ...cambios,
});

async function abrir(datos: EmbudoVista) {
  const servidor = instalarServidorFalso([
    vistaDe(crearEpisodio({ numero: 1, fechaHora: fechaRelativa(1) })),
  ]);
  const actual = datos;
  servidor.responder("GET /api/embudo", () => ({ cuerpo: actual }));
  const pantalla = montar("/");
  await screen.findByRole("heading", { level: 2, name: /Embudo de la fábrica/ });
  return { servidor, ...pantalla, usuario: userEvent.setup() };
}

describe("Embudo de la fábrica", () => {
  it("muestra los conteos de cada etapa, en orden", async () => {
    await abrir(vista());
    const etapas = await screen.findByRole("list", { name: "Etapas del embudo" });
    const filas = within(etapas).getAllByRole("listitem");
    expect(filas.map((f) => f.textContent)).toEqual([
      "Por revisar3",
      "Importado40",
      "Aprobado30",
      "Programado20",
      "Publicado8",
      "Medido5",
    ]);
  });

  it("«Buscar ahora» pide el escaneo y cuenta lo que trajo", async () => {
    const { servidor, usuario } = await abrir(vista());
    servidor.responder("POST /api/escaner/buscar", () => ({
      cuerpo: escaneo({
        nuevos: ["ep11-animal-11"],
        conflictos: [{ episodioId: "ep09-animal-9", motivo: "x" }],
      }),
    }));
    await usuario.click(screen.getByRole("button", { name: "Buscar ahora" }));
    await waitFor(() => expect(servidor.de("POST", "/escaner/buscar")).toHaveLength(1));
    expect(servidor.de("POST", "/escaner/buscar")[0]?.cuerpo).toEqual({});
    const estado = await screen.findByTestId("escaneo");
    expect(estado).toHaveTextContent("1 episodio(s) nuevo(s) · 1 conflicto(s) por revisar");
    expect(within(estado).getByRole("link", { name: "Ver conflictos" })).toHaveAttribute(
      "href",
      "/conexiones",
    );
  });
});

describe("fraseDeEscaneo", () => {
  it("resume cada estado sin inventar nada", () => {
    expect(fraseDeEscaneo(escaneo())).toBe("Sin novedades en content-creator.");
    expect(fraseDeEscaneo(escaneo({ estado: "independiente" }))).toMatch(/independiente/);
    expect(
      fraseDeEscaneo(escaneo({ estado: "sin_origen", mensaje: "No se encontró la cola." })),
    ).toBe("No se encontró la cola.");
    expect(fraseDeEscaneo(escaneo({ pendientes: ["a", "b", "c"] }))).toBe(
      "3 video(s) nuevo(s) sin importar",
    );
    expect(fraseDeEscaneo(escaneo({ videosSinEpisodio: ["a", "b"] }))).toBe(
      "2 video(s) sin episodio",
    );
  });
});
