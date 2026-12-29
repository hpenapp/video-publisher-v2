import path from "node:path";
import { describe, expect, it } from "vitest";
import { leerRango } from "../../src/server/http/rango.ts";
import { crearAppPrueba } from "../apoyo/app.ts";
import { crearEpisodio } from "../apoyo/fabricas.ts";

const CONTENIDO = Array.from({ length: 300 }, (_, i) => String(i % 10)).join("");

async function montar() {
  const prueba = await crearAppPrueba();
  const { guardado, raiz, idDe } = prueba;
  await raiz.escribir((await guardado(9)).video, CONTENIDO);
  return { ...prueba, url: `/media/${idDe(9)}/video` };
}

describe("medios por HTTP", () => {
  it("entrega el archivo completo con sus cabeceras", async () => {
    const { pedir, url } = await montar();
    const respuesta = await pedir("GET", url);
    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.body).toBe(CONTENIDO);
    expect(respuesta.headers).toMatchObject({
      "content-type": "video/mp4",
      "content-length": "300",
      "accept-ranges": "bytes",
      "cache-control": "private, no-cache",
    });
    expect(respuesta.headers.etag).toMatch(/^"12c-\d+"$/);
  });

  it.each([
    ["bytes=0-", 0, 299],
    ["bytes=0-99", 0, 99],
    ["bytes=-100", 200, 299],
    ["bytes=250-9999", 250, 299],
  ])("sirve el tramo %s", async (cabecera, inicio, fin) => {
    const { pedir, url } = await montar();
    const respuesta = await pedir("GET", url, { cabeceras: { range: cabecera } });
    expect(respuesta.statusCode).toBe(206);
    expect(respuesta.headers["content-range"]).toBe(`bytes ${inicio}-${fin}/300`);
    expect(respuesta.headers["content-length"]).toBe(String(fin - inicio + 1));
    expect(respuesta.body).toBe(CONTENIDO.slice(inicio, fin + 1));
  });

  it("responde 416 fuera del archivo", async () => {
    const { pedir, url } = await montar();
    for (const cabecera of ["bytes=300-", "bytes=-0"]) {
      const respuesta = await pedir("GET", url, { cabeceras: { range: cabecera } });
      expect(respuesta.statusCode).toBe(416);
      expect(respuesta.headers["content-range"]).toBe("bytes */300");
    }
  });

  it("HEAD da el tamaño sin cuerpo; If-None-Match e If-Range respetan el ETag", async () => {
    const { pedir, url } = await montar();
    const cabeza = await pedir("HEAD", url);
    expect(cabeza.statusCode).toBe(200);
    expect(cabeza.headers["content-length"]).toBe("300");
    expect(cabeza.body).toBe("");

    const etag = cabeza.headers.etag as string;
    const igual = await pedir("GET", url, { cabeceras: { "if-none-match": etag } });
    expect(igual.statusCode).toBe(304);
    const viejo = await pedir("GET", url, {
      cabeceras: { range: "bytes=0-9", "if-range": '"otro"' },
    });
    expect(viejo.statusCode).toBe(200);
  });

  it("sirve la portada como PNG", async () => {
    const { pedir, idDe } = await montar();
    const respuesta = await pedir("GET", `/media/${idDe(9)}/portada`);
    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.headers["content-type"]).toBe("image/png");
  });

  it("travesías, ids inexistentes y rutas desconocidas dan 403/404 sin filtrar nada", async () => {
    const { pedir, raiz } = await montar();
    for (const url of [
      "/media/..%2f..%2f",
      "/media/..%2f..%2fpackage.json/video",
      "/media/..%5c..%5c/video",
      "/media/ep99-nada/video",
      "/media/ep09-animal-9/otra",
      "/media",
    ]) {
      const respuesta = await pedir("GET", url);
      expect([403, 404]).toContain(respuesta.statusCode);
      expect(respuesta.body).not.toContain(path.basename(raiz.base));
      expect(respuesta.body).not.toMatch(/[A-Za-z]:[\\/]/);
    }
  });

  it.each([
    "../../secreto.mp4",
    "C:/Windows/secreto.mp4",
    "projects/../../secreto.mp4",
    "projects/publicacion/cola.json",
  ])("una fila con la ruta «%s» no se sirve ni se expone", async (ruta) => {
    const { pedir, almacen } = await montar();
    const malicioso = crearEpisodio({ numero: 50, video: ruta, portada: null });
    await almacen.transaccion((tx) => tx.episodios.insertar(malicioso));

    const respuesta = await pedir("GET", `/media/${malicioso.id}/video`);
    expect(respuesta.statusCode).toBe(403);
    expect(respuesta.body).not.toContain("secreto");

    const lista = await pedir("GET", "/api/episodios");
    expect(lista.statusCode).toBe(200);
    expect(lista.body).not.toContain("secreto");
    expect(lista.body).not.toContain("C:/Windows");
  });

  it("una portada que es un video se rechaza", async () => {
    const { pedir, almacen } = await montar();
    const cruzado = crearEpisodio({
      numero: 51,
      portada: "projects/animal-9/out/animal-9-v1.mp4",
    });
    await almacen.transaccion((tx) => tx.episodios.insertar(cruzado));
    expect((await pedir("GET", `/media/${cruzado.id}/portada`)).statusCode).toBe(403);
  });
});

describe("leerRango", () => {
  it("ignora lo mal formado y rechaza lo imposible", () => {
    for (const cabecera of [undefined, "", "bytes=-", "bytes=5-1", "bytes=0-1,4-5", "items=0-1"]) {
      expect(leerRango(cabecera, 10)).toBeNull();
    }
    expect(leerRango("bytes=0-", 0)).toBe("insatisfacible");
    expect(leerRango("bytes=-5", 0)).toBe("insatisfacible");
    expect(leerRango("bytes=-50", 10)).toEqual({ inicio: 0, fin: 9 });
  });
});
