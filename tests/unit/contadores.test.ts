import { describe, expect, it } from "vitest";
import { contar, medir, textoCompleto } from "../../src/compartido/contadores.ts";
import type { Red, Unidad } from "../../src/compartido/redes.ts";

describe("medir", () => {
  it.each<[string, string, number, number, number]>([
    ["león", "🦁", 1, 2, 4],
    ["familia", "👨‍👩‍👧", 5, 8, 18],
    ["ñ compuesta", "ñ", 1, 1, 2],
    ["ñ descompuesta", "ñ", 2, 2, 3],
    ["euro", "€", 1, 1, 3],
    ["vacío", "", 0, 0, 0],
  ])("%s", (_nombre, valor, puntos, utf16, bytes) => {
    expect(medir(valor, "puntos")).toBe(puntos);
    expect(medir(valor, "utf16")).toBe(utf16);
    expect(medir(valor, "bytes")).toBe(bytes);
    expect(medir(valor, "bytes")).toBe(Buffer.byteLength(valor, "utf8"));
  });
});

describe("contar", () => {
  it.each<[Red, string, number, Unidad]>([
    ["youtube", "a".repeat(5000), 5000, "bytes"],
    ["youtube", "🦁".repeat(1250), 5000, "bytes"],
    ["tiktok", "a".repeat(2200), 2200, "utf16"],
    ["tiktok", "🦁".repeat(1100), 2200, "utf16"],
    ["instagram", "a".repeat(2200), 2200, "puntos"],
    ["instagram", "🦁".repeat(2200), 2200, "puntos"],
    ["facebook", "a".repeat(2200), 2200, "puntos"],
    ["facebook", "🦁".repeat(2200), 2200, "puntos"],
  ])("%s: justo en el límite y uno más", (red, enLimite, maximo, unidad) => {
    expect(contar(red, "texto", enLimite)).toEqual({
      usados: maximo,
      maximo,
      unidad,
      excede: false,
    });
    expect(contar(red, "texto", `${enLimite}a`)).toEqual({
      usados: maximo + 1,
      maximo,
      unidad,
      excede: true,
    });
  });

  it("youtube: pocos caracteres pueden exceder en bytes", () => {
    expect(contar("youtube", "texto", "ñ".repeat(2501))).toMatchObject({
      unidad: "bytes",
      usados: 5002,
      excede: true,
    });
  });

  it("título de YouTube: 100 puntos de código y 101", () => {
    expect(contar("youtube", "titulo", "🦁".repeat(100))).toEqual({
      usados: 100,
      maximo: 100,
      unidad: "puntos",
      excede: false,
    });
    expect(contar("youtube", "titulo", "🦁".repeat(101)).excede).toBe(true);
  });

  it("solo YouTube tiene título", () => {
    expect(() => contar("tiktok", "titulo", "x")).toThrow();
  });
});

describe("textoCompleto", () => {
  it("une según la red", () => {
    expect(textoCompleto("youtube", "T", ["#a", "#b"])).toBe("T\n\n#a #b");
    expect(textoCompleto("tiktok", "T", ["#a", "#b"])).toBe("T\n#a #b");
    expect(textoCompleto("instagram", "T", ["#a"])).toBe("T\n\n#a");
    expect(textoCompleto("facebook", "T", ["#a"])).toBe("T\n\n#a");
    expect(textoCompleto("facebook", "T", [])).toBe("T");
  });
});
