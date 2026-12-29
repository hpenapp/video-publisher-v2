import { describe, expect, it } from "vitest";
import { EVENTOS_V2, frase } from "../../src/web/paginas/frasesBitacora.ts";

const con = (evento: string, episodioId: string | null, red: "youtube" | null) => ({
  evento,
  origen: "v2" as const,
  episodioId,
  red,
});

describe("frase de la bitácora", () => {
  it("no repite «episodio» ni «red» al nombrar el id y la red", () => {
    expect(frase(con("aprobacion", "ep03-animal-3", null))).toBe(
      "Se aprobó el episodio ep03-animal-3",
    );
    expect(frase(con("edicion", "ep03-animal-3", null))).toBe("Se editó el episodio ep03-animal-3");
    expect(frase(con("estado-red", "ep03-animal-3", "youtube"))).toBe(
      "Cambió el estado en YouTube del episodio ep03-animal-3",
    );
    expect(frase(con("restablecimiento", "ep03-animal-3", "youtube"))).toBe(
      "Se restableció la red de YouTube del episodio ep03-animal-3",
    );
    expect(frase(con("subida-terminada", "ep03-animal-3", "youtube"))).toBe(
      "Terminó una subida del episodio ep03-animal-3 en YouTube",
    );
  });

  it("una subida terminada dice si falló o quedó sin confirmar", () => {
    const base = con("subida-terminada", "ep03-animal-3", "youtube");
    expect(frase({ ...base, datos: { resultado: "fallido" } })).toBe(
      "Falló una subida del episodio ep03-animal-3 en YouTube",
    );
    expect(frase({ ...base, datos: { resultado: "incierto" } })).toBe(
      "Quedó sin confirmar una subida del episodio ep03-animal-3 en YouTube",
    );
    expect(frase({ ...base, datos: { resultado: "exito" } })).toBe(
      "Terminó una subida del episodio ep03-animal-3 en YouTube",
    );
  });

  it("una vinculación externa nombra el episodio y la red", () => {
    expect(frase(con("vinculacion-externa", "ep03-animal-3", "youtube"))).toBe(
      "Se vinculó una publicación externa en YouTube del episodio ep03-animal-3",
    );
  });

  it("una eliminación nombra el episodio", () => {
    expect(frase(con("eliminacion", "ep03-animal-3", null))).toBe(
      "Se eliminó el episodio ep03-animal-3",
    );
  });

  it("una simulación nombra sus redes", () => {
    const base = con("simulacion", "ep03-animal-3", null);
    expect(frase({ ...base, datos: { redes: ["youtube", "tiktok"] } })).toBe(
      "Se simuló una publicación del episodio ep03-animal-3 en YouTube y TikTok",
    );
  });

  it("sin id ni red devuelve solo el título; los eventos de v1 llevan su nombre", () => {
    expect(frase(con("corte", null, null))).toBe("Corte definitivo: v2 queda como única app");
    expect(frase({ evento: "publicado-manual", origen: "v1", episodioId: "ep01", red: null })).toBe(
      "Evento «publicado-manual» de v1 del episodio ep01",
    );
  });

  it("ningún evento de v2 produce palabras repetidas seguidas ni «episodio» dos veces", () => {
    for (const evento of EVENTOS_V2) {
      for (const red of [null, "youtube"] as const) {
        const texto = frase(con(evento, "ep01-x", red));
        expect(texto.match(/episodio/g)?.length ?? 0, texto).toBeLessThanOrEqual(1);
        expect(texto, texto).not.toMatch(/\b(\p{L}+) \1\b/u);
      }
    }
  });
});
