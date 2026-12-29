/** Reglas puras de publicaciones externas: claves de URL, sugerencias y vinculación. */
import { describe, expect, it } from "vitest";
import {
  claveDeUrl,
  type PostExterno,
  sugerirPost,
  vincularExterno,
} from "../../src/compartido/externos.ts";
import { ErrorDominio } from "../../src/compartido/tipos.ts";
import { crearEpisodio } from "../apoyo/fabricas.ts";

const FECHA = "2030-01-19T15:00:00-06:00";

function post(id: string, cambios: Partial<PostExterno> = {}): PostExterno {
  return {
    id,
    red: "instagram",
    platformPostId: null,
    url: null,
    texto: "",
    publicadoEn: null,
    ...cambios,
  };
}

const episodioIg = (cambios: Parameters<typeof crearEpisodio>[0] = {}) =>
  crearEpisodio({
    fechaHora: FECHA,
    redes: {
      instagram: {
        estado: "publicado",
        texto: "Los leones duermen muchísimas horas cada día",
        ...cambios.redes?.instagram,
      },
    },
  });

describe("claveDeUrl", () => {
  it("extrae el shortcode de Instagram", () => {
    for (const url of [
      "https://www.instagram.com/reel/AbC_12-x/",
      "https://instagram.com/reels/AbC_12-x?igsh=1",
      "https://www.instagram.com/p/AbC_12-x/",
      "https://www.instagram.com/usuario/reel/AbC_12-x/",
    ]) {
      expect(claveDeUrl("instagram", url)).toBe("AbC_12-x");
    }
  });
  it("extrae el id numérico de TikTok", () => {
    expect(claveDeUrl("tiktok", "https://www.tiktok.com/@yo/video/7123456789012345678?a=1")).toBe(
      "7123456789012345678",
    );
    expect(claveDeUrl("tiktok", "https://www.tiktok.com/@yo/photo/7123456789012345678")).toBe(
      "7123456789012345678",
    );
  });
  it("otra URL http(s) queda como origen y ruta en minúsculas sin barra final", () => {
    expect(claveDeUrl("instagram", "https://Ejemplo.com/Algo/Mas/?x=1#y")).toBe(
      "https://ejemplo.com/algo/mas",
    );
  });
  it("devuelve null si está vacía o no es válida", () => {
    expect(claveDeUrl("instagram", null)).toBeNull();
    expect(claveDeUrl("instagram", "  ")).toBeNull();
    expect(claveDeUrl("tiktok", "no es una url")).toBeNull();
    expect(claveDeUrl("tiktok", "ftp://x.com/video/1")).toBeNull();
  });
});

describe("sugerirPost", () => {
  it("coincide por URL (alta) aunque cambie la forma del enlace", () => {
    const episodio = episodioIg({
      redes: { instagram: { url: "https://www.instagram.com/p/ZZ9/" } },
    });
    const sugerencia = sugerirPost(episodio, "instagram", [
      post("a", { url: "https://www.instagram.com/reel/OTRO/" }),
      post("b", { url: "https://instagram.com/reel/ZZ9?igsh=1" }),
    ]);
    expect(sugerencia).toEqual({ postId: "b", motivo: "url", confianza: "alta" });
  });
  it("coincide por platformPostId contenido en la URL", () => {
    const episodio = episodioIg({
      redes: { instagram: { url: "https://enlace.example/x/17900000000000001" } },
    });
    expect(
      sugerirPost(episodio, "instagram", [post("a", { platformPostId: "17900000000000001" })]),
    ).toEqual({ postId: "a", motivo: "url", confianza: "alta" });
  });
  it("fecha y texto: alta si el texto es muy parecido y está a menos de 24 h", () => {
    const episodio = episodioIg();
    const cercano = post("a", {
      texto: "Los leones duermen muchísimas horas cada día #leones",
      publicadoEn: "2030-01-19T22:00:00Z",
    });
    expect(sugerirPost(episodio, "instagram", [cercano])).toEqual({
      postId: "a",
      motivo: "fecha_y_texto",
      confianza: "alta",
    });
    const lejano = { ...cercano, id: "b", publicadoEn: "2030-01-21T22:00:00Z" };
    expect(sugerirPost(episodio, "instagram", [lejano])).toEqual({
      postId: "b",
      motivo: "fecha_y_texto",
      confianza: "media",
    });
  });
  it("solo texto: parecido pero fecha lejana o desconocida", () => {
    const episodio = episodioIg();
    expect(
      sugerirPost(episodio, "instagram", [
        post("a", { texto: "Los leones duermen muchísimas horas", publicadoEn: null }),
      ]),
    ).toEqual({ postId: "a", motivo: "texto", confianza: "media" });
  });
  it("solo fecha: un único post cercano sin texto parecido", () => {
    const episodio = episodioIg();
    expect(
      sugerirPost(episodio, "instagram", [
        post("a", { texto: "otra cosa", publicadoEn: "2030-01-19T20:00:00Z" }),
        post("b", { texto: "algo distinto", publicadoEn: "2030-03-01T20:00:00Z" }),
      ]),
    ).toEqual({ postId: "a", motivo: "fecha", confianza: "media" });
  });
  it("no adivina entre dos posts igual de cercanos", () => {
    const episodio = episodioIg();
    expect(
      sugerirPost(episodio, "instagram", [
        post("a", { publicadoEn: "2030-01-19T20:00:00Z" }),
        post("b", { publicadoEn: "2030-01-19T22:00:00Z" }),
      ]),
    ).toBeNull();
  });
  it("sin coincidencias devuelve null", () => {
    const episodio = episodioIg();
    expect(sugerirPost(episodio, "instagram", [])).toBeNull();
    expect(
      sugerirPost(episodio, "instagram", [
        post("a", { texto: "nada que ver", publicadoEn: "2031-01-01T00:00:00Z" }),
      ]),
    ).toBeNull();
  });
});

describe("vincularExterno", () => {
  const sinTrabajos = { trabajosAbiertos: [] };

  it.each(["publicado", "programado"] as const)("vincula un episodio %s sin idRemoto", (estado) => {
    const episodio = crearEpisodio({
      redes: { instagram: { estado, ultimoError: "x", nota: "y", url: "https://a.example/1" } },
    });
    const nuevo = vincularExterno(
      episodio,
      { red: "instagram", idRemoto: " ext-1 ", url: "https://www.instagram.com/reel/A/" },
      sinTrabajos,
    );
    if (nuevo instanceof ErrorDominio) throw nuevo;
    expect(nuevo.redes.instagram).toMatchObject({
      estado: "publicado",
      idRemoto: "ext-1",
      url: "https://www.instagram.com/reel/A/",
      ultimoError: null,
      nota: null,
    });
    expect(episodio.redes.instagram.idRemoto).toBeNull();
  });
  it("conserva la URL guardada si no llega una", () => {
    const episodio = crearEpisodio({
      redes: { tiktok: { estado: "publicado", url: "https://t.example/1" } },
    });
    const nuevo = vincularExterno(episodio, { red: "tiktok", idRemoto: "x" }, sinTrabajos);
    expect(nuevo).not.toBeInstanceOf(ErrorDominio);
    expect((nuevo as typeof episodio).redes.tiktok.url).toBe("https://t.example/1");
  });
  it.each(["borrador", "aprobado"] as const)("rechaza un episodio %s", (estado) => {
    const episodio = crearEpisodio({ redes: { instagram: { estado } } });
    const error = vincularExterno(episodio, { red: "instagram", idRemoto: "x" }, sinTrabajos);
    expect(error).toBeInstanceOf(ErrorDominio);
    expect((error as ErrorDominio).codigo).toBe("bloqueado");
  });
  it("rechaza si la red ya tiene idRemoto", () => {
    const episodio = crearEpisodio({
      redes: { instagram: { estado: "publicado", idRemoto: "ya" } },
    });
    const error = vincularExterno(episodio, { red: "instagram", idRemoto: "x" }, sinTrabajos);
    expect((error as ErrorDominio).codigo).toBe("bloqueado");
  });
  it("rechaza si hay una subida en curso en esa red", () => {
    const episodio = crearEpisodio({ redes: { instagram: { estado: "programado" } } });
    const error = vincularExterno(
      episodio,
      { red: "instagram", idRemoto: "x" },
      { trabajosAbiertos: [{ red: "instagram", estado: "en_curso" }] },
    );
    expect((error as ErrorDominio).codigo).toBe("bloqueado");
    // Otra red con subida no estorba.
    expect(
      vincularExterno(
        episodio,
        { red: "instagram", idRemoto: "x" },
        { trabajosAbiertos: [{ red: "tiktok", estado: "en_curso" }] },
      ),
    ).not.toBeInstanceOf(ErrorDominio);
  });
  it("rechaza un id vacío y una URL inválida", () => {
    const episodio = crearEpisodio({ redes: { instagram: { estado: "publicado" } } });
    const vacio = vincularExterno(episodio, { red: "instagram", idRemoto: "  " }, sinTrabajos);
    expect((vacio as ErrorDominio).codigo).toBe("datos_invalidos");
    const url = vincularExterno(
      episodio,
      { red: "instagram", idRemoto: "x", url: "javascript:alert(1)" },
      sinTrabajos,
    );
    expect((url as ErrorDominio).codigo).toBe("datos_invalidos");
  });
});
