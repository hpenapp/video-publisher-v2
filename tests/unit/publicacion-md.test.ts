import { describe, expect, it } from "vitest";
import { estaConfirmada, leerPublicable } from "../../src/server/dominio/publicacion-md.ts";
import { publicacionMd } from "../apoyo/publicacion-md.ts";

describe("publicacion.md", () => {
  it("lee textos, hashtags, niños, IA y salida", () => {
    const datos = leerPublicable(
      publicacionMd(19, { vinietas: ["- Confirmado: sí", "- Salida: 2030-02-01 09:30"] }),
      19,
    );
    expect(datos).toMatchObject({
      fechaHora: "2030-02-01T09:30:00-06:00",
      madeForKids: true,
      aiDisclosure: false,
      yaPublicado: false,
    });
    expect(datos.redes.youtube).toEqual({
      titulo: "¿Qué hace este animal? 🦁",
      texto: "Primer párrafo.\n\nSegundo párrafo.",
      hashtags: ["#PioExplora", "#Shorts"],
    });
    expect(datos.redes.tiktok).toEqual({
      titulo: null,
      texto: "Texto de TikTok.\nOtra línea.",
      hashtags: ["#PioExplora", "#niños"],
    });
  });

  it("admite BOM y finales de línea de Windows; sin salida usa la propuesta", () => {
    const contenido = `﻿${publicacionMd(3).replaceAll("\n", "\r\n")}`;
    expect(estaConfirmada(contenido)).toBe(true);
    expect(leerPublicable(contenido, 3).fechaHora).toBeNull();
  });

  it("solo «Confirmado: sí» confirma", () => {
    expect(estaConfirmada(publicacionMd(1, { vinietas: [] }))).toBe(false);
    expect(estaConfirmada(publicacionMd(1, { vinietas: ["- Confirmado: no"] }))).toBe(false);
    for (const valor of ["quizá", "Sí", "si", "sí, pero espera", "sí (falta revisar)"]) {
      const contenido = publicacionMd(1, { vinietas: [`- Confirmado: ${valor}`] });
      expect(() => estaConfirmada(contenido), valor).toThrow("exactamente");
    }
  });

  it("reconoce lo ya publicado o que no debe subirse, pero no en los textos de las redes", () => {
    for (const linea of [
      "- Estado: ya publicado o programado por el autor",
      "- Estado: ya programado en Studio",
      "- Nota: NO volver a subir",
    ]) {
      expect(leerPublicable(publicacionMd(1, { vinietas: [linea] }), 1).yaPublicado, linea).toBe(
        true,
      );
    }
    const notas = `${publicacionMd(1)}\n## Notas\nNo volver a subir.\n`;
    expect(leerPublicable(notas, 1).yaPublicado).toBe(true);
    const texto = publicacionMd(1).replace("Primer párrafo.", "Ya se publicó el libro.");
    expect(leerPublicable(texto, 1).yaPublicado).toBe(false);
  });

  it.each([
    ["otro número", publicacionMd(2), "El encabezado dice 2"],
    ["sin sección", publicacionMd(1).replace("## TikTok", "## Otra"), "## TikTok"],
    ["sección repetida", `${publicacionMd(1)}\n## TikTok\n`, "repetida"],
    ["sin título", publicacionMd(1).replace("**Título:**", "Título:"), "**Título:**"],
    ["sin viñeta", publicacionMd(1).replace("- Etiqueta de IA: no", ""), "Etiqueta de IA"],
    ["fecha imposible", publicacionMd(1, { vinietas: ["- Salida: 2030-02-30 10:00"] }), "«Salida»"],
  ])("rechaza: %s", (_caso, contenido, mensaje) => {
    expect(() => leerPublicable(contenido, 1)).toThrow(mensaje);
  });
});
