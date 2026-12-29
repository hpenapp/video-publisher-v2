import { createHash } from "node:crypto";
import { rm } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { EpisodioVista } from "../../src/server/dominio/vista.ts";
import { codigoDe, crearAppPrueba } from "../apoyo/app.ts";

const fechaHora = "2030-01-01T15:00:00-06:00";
const video = (carpeta: string, version = 1) => `out/${carpeta}/${carpeta}-v${version}.mp4`;

describe("episodios desde out/", () => {
  it("toma el número de la carpeta, sirve el medio y detecta versiones", async () => {
    const { pedir, raiz } = await crearAppPrueba({ episodios: 2 });
    const arbolPortada = "out/120-trex/portada-120-trex-1080x1920.png";
    await raiz.escribir(video("120-trex"), "uno");
    await raiz.escribir(arbolPortada, "portada");

    const creado = await pedir("POST", "/api/episodios", {
      cuerpo: { video: video("120-trex"), portada: arbolPortada, fechaHora },
    });

    expect(creado.statusCode).toBe(201);
    expect(creado.json()).toMatchObject({ id: "ep120-trex", numero: 120 });
    expect((await pedir("GET", "/media/ep120-trex/video")).body).toBe("uno");
    expect((await pedir("GET", "/media/ep120-trex/portada")).body).toBe("portada");

    await raiz.escribir(video("120-trex", 2), "dos");
    const descubierto = (await pedir("GET", "/api/descubrimiento")).json();
    expect(descubierto).toMatchObject({
      videosNuevos: [],
      versionesNuevas: [{ episodioId: "ep120-trex", version: 2, versionActual: 1 }],
    });
    const editado = await pedir("PUT", "/api/episodios/ep120-trex", {
      cuerpo: { version: 1, video: video("120-trex", 2) },
    });
    expect(editado.statusCode).toBe(200);
  });

  it("un número repetido da un error claro y no renumera", async () => {
    const { pedir, raiz, almacen } = await crearAppPrueba({ episodios: 2 });
    await raiz.escribir(video("002-leon"), "uno");

    const respuesta = await pedir("POST", "/api/episodios", {
      cuerpo: { video: video("002-leon"), portada: null, fechaHora },
    });

    expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([409, "bloqueado"]);
    expect(respuesta.body).toContain("El número 2 de la carpeta «002-leon»");
    expect(await almacen.leer((tx) => tx.episodios.listar())).toHaveLength(2);
  });

  it("al editar rechaza el video de una carpeta con otro número", async () => {
    const { pedir, raiz, guardado, idDe } = await crearAppPrueba();
    await raiz.escribir(video("001-leon"), "uno");

    const respuesta = await pedir("PUT", `/api/episodios/${idDe(9)}`, {
      cuerpo: { version: 1, video: video("001-leon") },
    });

    expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([409, "bloqueado"]);
    expect(respuesta.body).toContain("es del episodio 1");
    expect((await guardado(9)).video).toBe("projects/animal-9/out/animal-9-v1.mp4");
  });

  it("ordena los videos nuevos por número", async () => {
    const { pedir, raiz } = await crearAppPrueba({ episodios: 0, importar: false });
    for (const carpeta of ["120-trex", "10-lobo", "2-oso"]) {
      await raiz.escribir(video(carpeta), carpeta);
    }
    const { videosNuevos } = (await pedir("GET", "/api/descubrimiento")).json<{
      videosNuevos: { slug: string }[];
    }>();
    expect(videosNuevos.map((v) => v.slug)).toEqual(["2-oso", "10-lobo", "120-trex"]);
  });
});

describe("portada y versión de out/ en el episodio", () => {
  const portada = (carpeta: string) => `out/${carpeta}/portada-${carpeta}-1080x1920.png`;
  const sha = (texto: string) => createHash("sha256").update(texto).digest("hex");

  it("expone la huella de la portada y `null` si falta", async () => {
    const { vista, raiz, guardado } = await crearAppPrueba();
    expect((await vista(9)).portadaSha256).toBe(sha("portada ficticia 9"));

    await rm(path.join(raiz.raiz, (await guardado(9)).portada as string));
    expect((await vista(9)).portadaSha256).toBeNull();
  });

  it("ofrece lo de out/ a un episodio sin publicar hasta que lo usa", async () => {
    const { pedir, raiz, vista, idDe } = await crearAppPrueba();
    expect((await vista(9)).versionOut).toBeNull();

    await raiz.escribir(portada("009-animal-9"), "portada nueva");
    expect((await vista(9)).versionOut).toEqual({
      portada: portada("009-animal-9"),
      portadaNueva: true,
      video: null,
      videoNuevo: false,
    });

    await raiz.escribir(video("009-animal-9", 2), "video nuevo");
    const oferta = { portada: portada("009-animal-9"), video: video("009-animal-9", 2) };
    expect((await vista(9)).versionOut).toEqual({
      ...oferta,
      portadaNueva: true,
      videoNuevo: true,
    });
    const lista = (await pedir("GET", "/api/episodios")).json<{ episodios: EpisodioVista[] }>();
    expect(lista.episodios.find((e) => e.id === idDe(9))?.versionOut).toMatchObject(oferta);

    const editado = await pedir("PUT", `/api/episodios/${idDe(9)}`, {
      cuerpo: { version: 1, ...oferta },
    });
    expect(editado.statusCode).toBe(200);
    expect((await vista(9)).versionOut).toBeNull();
    expect((await vista(9)).portadaSha256).toBe(sha("portada nueva"));

    // El mismo nombre con otro contenido también es un video nuevo.
    await raiz.escribir(video("009-animal-9", 2), "video rehecho y más largo");
    expect((await vista(9)).versionOut).toMatchObject({ videoNuevo: true, portadaNueva: false });
  });

  it("no ofrece nada a uno publicado ni con dos carpetas del mismo número", async () => {
    const { raiz, vista } = await crearAppPrueba();
    await raiz.escribir(video("001-animal-1"), "uno");
    await raiz.escribir(portada("001-animal-1"), "p");
    expect((await vista(1)).versionOut).toBeNull();

    await raiz.escribir(video("009-animal-9"), "a");
    await raiz.escribir(video("009-repetido"), "b");
    expect((await vista(9)).versionOut).toBeNull();
  });

  it("el descubrimiento pone las versiones de out/ antes que las de projects/", async () => {
    const { pedir, raiz, idDe } = await crearAppPrueba();
    await raiz.escribir(video("011-loro"), "uno");
    await pedir("POST", "/api/episodios", {
      cuerpo: { video: video("011-loro"), portada: null, fechaHora },
    });
    await raiz.escribir(video("011-loro", 2), "dos");
    await raiz.escribir("projects/animal-2/out/animal-2-v2.mp4", "p2");
    await raiz.escribir("projects/animal-9/out/animal-9-v2.mp4", "p9");

    const { versionesNuevas } = (await pedir("GET", "/api/descubrimiento")).json<{
      versionesNuevas: { episodioId: string }[];
    }>();

    expect(versionesNuevas.map((v) => v.episodioId)).toEqual(["ep11-loro", idDe(2), idDe(9)]);
  });
});
