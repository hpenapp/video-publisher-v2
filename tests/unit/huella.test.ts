import { describe, expect, it } from "vitest";
import { REDES } from "../../src/compartido/redes.ts";
import { type Episodio, ErrorDominio } from "../../src/compartido/tipos.ts";
import { calcularHuella, jsonCanonico } from "../../src/server/dominio/huella.ts";
import { crearEpisodio, fechaRelativa, SHA_PORTADA, SHA_VIDEO } from "../apoyo/fabricas.ts";

const DORADO = "69836e8190b0ef5db5d654d7b7b3978390a47cfe12293060b711b8ad6f7d7487";

const YOUTUBE = JSON.parse(
  String.raw`{"titulo":"¿Prueba? 🦁","texto":"Línea «uno»\n\"dos\" \\ 👨‍👩‍👧","hashtags":["#PioExplora","#niños"]}`,
) as { titulo: string; texto: string; hashtags: string[] };

function episodioDorado(): Episodio {
  return crearEpisodio({
    id: "ep01-prueba",
    fechaHora: "2030-01-15T15:00:00-06:00",
    madeForKids: true,
    aiDisclosure: true,
    redes: {
      youtube: YOUTUBE,
      tiktok: { texto: "T", hashtags: ["#a"] },
      instagram: { texto: "I", hashtags: ["#b"] },
      facebook: { texto: "F", hashtags: ["#c"] },
    },
  });
}

const huella = (episodio: Episodio) => calcularHuella(episodio, SHA_VIDEO, SHA_PORTADA);

function alterar(cambio: (episodio: Episodio) => void): Episodio {
  const copia = structuredClone(episodioDorado());
  cambio(copia);
  return copia;
}

describe("calcularHuella", () => {
  it("coincide con el vector dorado", () => {
    expect(huella(episodioDorado())).toBe(DORADO);
  });

  it.each<[string, (episodio: Episodio) => void]>([
    ["id", (e) => (e.id = "ep02-prueba")],
    ["fechaHora", (e) => (e.fechaHora = fechaRelativa(1))],
    ["madeForKids", (e) => (e.madeForKids = false)],
    ["aiDisclosure", (e) => (e.aiDisclosure = false)],
    ["título de youtube", (e) => (e.redes.youtube.titulo = "Otro")],
    ...REDES.flatMap((red): [string, (episodio: Episodio) => void][] => [
      [`texto de ${red}`, (e) => (e.redes[red].texto += ".")],
      [`hashtags de ${red}`, (e) => e.redes[red].hashtags.push("#mas")],
      [`fecha propia de ${red}`, (e) => (e.redes[red].fechaHora = e.fechaHora)],
    ]),
  ])("cambia al cambiar %s", (_nombre, cambio) => {
    expect(huella(alterar(cambio))).not.toBe(DORADO);
  });

  it("cambia con el hash del video o de la portada", () => {
    const episodio = episodioDorado();
    expect(calcularHuella(episodio, "c".repeat(64), SHA_PORTADA)).not.toBe(DORADO);
    expect(calcularHuella(episodio, SHA_VIDEO, "c".repeat(64))).not.toBe(DORADO);
    expect(calcularHuella(episodio, SHA_VIDEO, null)).not.toBe(DORADO);
    expect(calcularHuella(episodio, null, SHA_PORTADA)).not.toBe(DORADO);
  });

  it("no cambia con estado, identificadores, notas ni rutas", () => {
    const episodio = alterar((e) => {
      e.version = 9;
      e.numero = 9;
      e.video = "projects/otro/out/otro-v1.mp4";
      e.portada = null;
      e.aprobacion = { por: "x", fecha: "y", huella: "z", textoDelSi: "sí" };
      for (const red of REDES) {
        Object.assign(e.redes[red], {
          estado: "error",
          idRemoto: "123",
          url: "https://ejemplo.invalid/v",
          nota: "nota",
          ultimoError: "error",
          idempotencyKey: "otra",
          ciclo: 4,
        });
      }
    });
    expect(huella(episodio)).toBe(DORADO);
  });

  it("vuelve al original al quitar la sobrescritura de fecha", () => {
    const episodio = alterar((e) => (e.redes.tiktok.fechaHora = fechaRelativa(2)));
    expect(huella(episodio)).not.toBe(DORADO);
    episodio.redes.tiktok.fechaHora = null;
    expect(huella(episodio)).toBe(DORADO);
  });

  it("no firma un título en redes que no lo llevan", () => {
    expect(huella(alterar((e) => (e.redes.tiktok.titulo = "sobra")))).toBe(DORADO);
  });

  it("no depende del orden de las claves", () => {
    const episodio = episodioDorado();
    const invertir = <T extends object>(objeto: T) =>
      Object.fromEntries(Object.entries(objeto).reverse()) as T;
    const desordenado = invertir({
      ...episodio,
      redes: invertir({ ...episodio.redes, youtube: invertir(episodio.redes.youtube) }),
    });
    expect(huella(desordenado)).toBe(DORADO);
    expect(jsonCanonico({ b: 1, a: { d: null, c: [true, "ñ"] } })).toBe(
      '{"a":{"c":[true,"ñ"],"d":null},"b":1}',
    );
  });

  it("rechaza sustitutos sueltos", () => {
    expect(() => huella(alterar((e) => (e.redes.facebook.texto = "\ud800")))).toThrow(ErrorDominio);
  });
});
