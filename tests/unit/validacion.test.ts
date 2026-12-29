import { describe, expect, it } from "vitest";
import { REDES, type Red } from "../../src/compartido/redes.ts";
import type { Publicacion } from "../../src/compartido/tipos.ts";
import { validarEpisodio } from "../../src/compartido/validacion.ts";
import { crearEpisodio } from "../apoyo/fabricas.ts";

const codigos = (red: Red, cambios: Partial<Publicacion>) =>
  validarEpisodio(crearEpisodio({ redes: { [red]: cambios } })).map((p) => p.codigo);

const etiquetas = (n: number) => Array.from({ length: n }, (_, i) => `#e${i}`);

describe("validarEpisodio", () => {
  it("un episodio correcto no tiene problemas", () => {
    expect(validarEpisodio(crearEpisodio())).toEqual([]);
  });

  // La unión y el hashtag «#a» ocupan parte del límite.
  it.each<[Red, number]>([
    ["youtube", 5000 - 4],
    ["tiktok", 2200 - 3],
    ["instagram", 2200 - 4],
    ["facebook", 2200 - 4],
  ])("%s: texto completo en el límite y +1", (red, largo) => {
    const hashtags = ["#a"];
    expect(codigos(red, { texto: "a".repeat(largo), hashtags })).toEqual([]);
    expect(codigos(red, { texto: "a".repeat(largo + 1), hashtags })).toEqual(["texto_largo"]);
  });

  it("youtube limita por bytes además de por caracteres", () => {
    const hashtags = ["#a"];
    expect(codigos("youtube", { texto: "ñ".repeat(2498), hashtags })).toEqual([]);
    expect(codigos("youtube", { texto: `${"ñ".repeat(2498)}a`, hashtags })).toEqual([
      "texto_largo",
    ]);
  });

  it("tiktok cuenta unidades UTF-16 e instagram puntos de código", () => {
    const cambios = { texto: "🦁".repeat(1500), hashtags: ["#a"] };
    expect(codigos("tiktok", cambios)).toEqual(["texto_largo"]);
    expect(codigos("instagram", cambios)).toEqual([]);
  });

  it.each<[Red, number]>([
    ["youtube", 7],
    ["tiktok", 5],
    ["instagram", 5],
    ["facebook", 6],
  ])("%s: de 1 a %i hashtags", (red, maximo) => {
    expect(codigos(red, { hashtags: etiquetas(1) })).toEqual([]);
    expect(codigos(red, { hashtags: etiquetas(maximo) })).toEqual([]);
    expect(codigos(red, { hashtags: etiquetas(maximo + 1) })).toEqual(["hashtags_cantidad"]);
    expect(codigos(red, { hashtags: [] })).toEqual(["hashtags_cantidad"]);
  });

  it("acepta hashtags con acentos, números y guion bajo", () => {
    expect(codigos("youtube", { hashtags: ["#océano", "#Niños_3", "#ÁRBOL"] })).toEqual([]);
  });

  it.each(["", "#", "sinalmohadilla", "#con espacio", "#con-guion", "#🦁", "##doble"])(
    "rechaza el hashtag «%s»",
    (hashtag) => {
      expect(codigos("tiktok", { hashtags: [hashtag] })).toContain("hashtag_invalido");
    },
  );

  it("rechaza repetidos sin distinguir mayúsculas", () => {
    expect(codigos("facebook", { hashtags: ["#Ñandú", "#ñandú"] })).toEqual(["hashtag_repetido"]);
  });

  it("exige texto y prohíbe «#» dentro", () => {
    expect(codigos("instagram", { texto: "  \n " })).toEqual(["texto_vacio"]);
    expect(codigos("instagram", { texto: "mira #esto" })).toEqual(["texto_con_hashtag"]);
  });

  it("título de YouTube: obligatorio, 1–100, sin < ni >", () => {
    expect(codigos("youtube", { titulo: "a" })).toEqual([]);
    expect(codigos("youtube", { titulo: "🦁".repeat(100) })).toEqual([]);
    expect(codigos("youtube", { titulo: "🦁".repeat(101) })).toEqual(["titulo_largo"]);
    expect(codigos("youtube", { titulo: "" })).toEqual(["titulo_vacio"]);
    expect(codigos("youtube", { titulo: null })).toEqual(["titulo_vacio"]);
    expect(codigos("youtube", { titulo: "a<b" })).toEqual(["titulo_simbolos"]);
    expect(codigos("youtube", { titulo: "a>b" })).toEqual(["titulo_simbolos"]);
  });

  it("las demás redes no llevan título", () => {
    expect(codigos("tiktok", { titulo: "sobra" })).toEqual(["titulo_no_permitido"]);
  });

  it.each([
    "Suscríbete ya",
    "suscribanse",
    "Dale like",
    "dale me gusta",
    "Den like",
    "Síguenos",
    "sigueme",
    "Comenta abajo",
    "comenta",
    "comenten",
    "Comparte esto",
    "compartan",
    "Activa la campanita",
    "Debemos cuidar el mar",
  ])("la regla editorial bloquea «%s»", (texto) => {
    expect(codigos("facebook", { texto })).toEqual(["regla_editorial"]);
    expect(codigos("youtube", { titulo: texto })).toEqual(["regla_editorial"]);
  });

  it.each(["Un comentario curioso", "comentaristas", "Ellos comparten el nido"])(
    "la regla editorial deja pasar «%s»",
    (texto) => {
      expect(codigos("facebook", { texto })).toEqual([]);
    },
  );

  it("detecta Unicode incompleto y fechas inválidas", () => {
    expect(codigos("tiktok", { texto: "roto \ud800" })).toEqual(["unicode_invalido"]);
    expect(codigos("tiktok", { fechaHora: "2030-02-30T10:00:00-06:00" })).toEqual([
      "fecha_invalida",
    ]);
    expect(validarEpisodio(crearEpisodio({ fechaHora: "mañana" }))).toMatchObject([
      { campo: "fechaHora", codigo: "fecha_invalida", nivel: "error" },
    ]);
  });

  it("las casillas apagadas son avisos, no errores", () => {
    const problemas = validarEpisodio(crearEpisodio({ madeForKids: false, aiDisclosure: false }));
    expect(problemas.map((p) => [p.campo, p.nivel])).toEqual([
      ["madeForKids", "aviso"],
      ["aiDisclosure", "aviso"],
    ]);
  });

  it("indica la red de cada problema", () => {
    const problemas = validarEpisodio(crearEpisodio({ todas: { texto: "" } }));
    expect(problemas.map((p) => p.red)).toEqual([...REDES]);
  });
});
