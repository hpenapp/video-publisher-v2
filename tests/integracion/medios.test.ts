import { createHash } from "node:crypto";
import { mkdir, symlink, utimes, writeFile } from "node:fs/promises";
import path from "node:path";
import { text } from "node:stream/consumers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { abrirAlmacenSqlite, EN_MEMORIA } from "../../src/server/almacen/sqlite.ts";
import { crearServicioHashes } from "../../src/server/casos/hashes.ts";
import { RutaProhibida } from "../../src/server/dominio/errores.ts";
import { crearMediosDisco } from "../../src/server/medios/disco.ts";
import type { AlmacenMedios } from "../../src/server/puertos/medios.ts";
import { crearRaiz, type Raiz } from "../apoyo/raiz.ts";

const VIDEO = "projects/animal-1/out/animal-1-v1.mp4";
const sha = (t: string) => createHash("sha256").update(t).digest("hex");

let raiz: Raiz;
let medios: AlmacenMedios;

beforeAll(async () => {
  raiz = await crearRaiz({ episodios: 1 });
  medios = crearMediosDisco(raiz.raiz);
  await raiz.escribir("projects/animal-1/out/animal-1-v2.mp4", "dos");
  await raiz.escribir("projects/animal-1/out/animal-1-v10.mp4", "diez");
  await raiz.escribir("projects/animal-1/out/otro-v3.mp4", "ajeno");
  await raiz.escribir("projects/animal-1/out/animal-1-v4.txt", "no");
  await raiz.escribir("projects/node_modules/out/node_modules-v1.mp4", "no");
  await raiz.escribir("projects/animal-1/node_modules/out/node_modules-v1.mp4", "no");
  await raiz.escribir("projects/publicacion/portadas/borrador.png", "no");

  // Fuera de la raíz: un video que solo se alcanza a través de una junction.
  const fuera = path.join(raiz.base, "fuera");
  await mkdir(path.join(fuera, "out"), { recursive: true });
  await writeFile(path.join(fuera, "out", "escape-v1.mp4"), "secreto");
  await symlink(fuera, path.join(raiz.raiz, "projects", "escape"), "junction");
  await mkdir(path.join(raiz.raiz, "projects", "tramposo"), { recursive: true });
  await symlink(
    path.join(fuera, "out"),
    path.join(raiz.raiz, "projects", "tramposo", "out"),
    "junction",
  );
  await writeFile(path.join(fuera, "out", "tramposo-v1.mp4"), "secreto");
});
afterAll(() => raiz.borrar());

describe("medios en disco", () => {
  it("da tamaño, fecha en nanosegundos y tipo", async () => {
    expect(await medios.info(VIDEO)).toEqual({
      tamano: "video ficticio 1".length,
      mtimeNs: expect.stringMatching(/^\d{18,}$/),
      tipo: "video/mp4",
    });
    expect(
      await medios.info("projects/publicacion/portadas/portada-ep01-animal-1-1080x1920.png"),
    ).toMatchObject({ tipo: "image/png" });
  });

  it("devuelve null si no existe o es una carpeta", async () => {
    expect(await medios.info("projects/animal-1/out/animal-1-v9.mp4")).toBeNull();
    expect(await medios.info("projects/no/hay.png")).toBeNull();
    await mkdir(path.join(raiz.raiz, "projects", "carpeta.mp4"));
    expect(await medios.info("projects/carpeta.mp4")).toBeNull();
    await expect(medios.abrir("projects/no/hay.png")).rejects.toMatchObject({
      codigo: "no_encontrado",
    });
  });

  it.each([
    "../fuera/out/escape-v1.mp4",
    "projects/../../fuera/out/escape-v1.mp4",
    "projects/.. /x.mp4",
    "projects\\animal-1\\out\\animal-1-v1.mp4",
    "..\\x.mp4",
    "/projects/animal-1/out/animal-1-v1.mp4",
    "C:/Windows/x.mp4",
    "c:x.mp4",
    "projects/a.mp4:flujo.png",
    "projects/a\0.mp4",
    "projects/publicacion/cola.json",
    "projects/animal-1/.env",
    "otra/x.mp4",
    "projects//x.mp4",
    "projects/./x.mp4",
    "",
  ])("prohíbe «%s»", async (ruta) => {
    await expect(medios.info(ruta)).rejects.toThrow(RutaProhibida);
    await expect(medios.abrir(ruta)).rejects.toThrow(RutaProhibida);
  });

  it("prohíbe una junction que sale de la raíz", async () => {
    for (const ruta of [
      "projects/escape/out/escape-v1.mp4",
      "projects/tramposo/out/escape-v1.mp4",
    ]) {
      await expect(medios.info(ruta)).rejects.toThrow(RutaProhibida);
      await expect(medios.abrir(ruta)).rejects.toMatchObject({ codigo: "ruta_prohibida" });
    }
  });

  it("lista versiones en orden numérico, sin node_modules ni lo que sale por junctions", async () => {
    const { videos, portadas } = await medios.listar();
    expect(videos.map((v) => [v.slug, v.version])).toEqual([
      ["animal-1", 1],
      ["animal-1", 2],
      ["animal-1", 10],
    ]);
    expect(portadas).toEqual([
      { ruta: "projects/publicacion/portadas/portada-ep01-animal-1-1080x1920.png" },
    ]);
  });

  it("abre completo o por rango con fin inclusivo", async () => {
    expect(await text(await medios.abrir(VIDEO))).toBe("video ficticio 1");
    expect(await text(await medios.abrir(VIDEO, { inicio: 6, fin: 13 }))).toBe("ficticio");
  });

  it("una raíz inexistente no tiene medios", async () => {
    const vacio = crearMediosDisco(path.join(raiz.base, "no-existe"));
    expect(await vacio.info(VIDEO)).toBeNull();
    expect(await vacio.listar()).toEqual({ videos: [], portadas: [] });
  });
});

describe("hashes de archivo", () => {
  it("usa la caché por fecha y tamaño, y `sinCache` recalcula", async () => {
    const almacen = abrirAlmacenSqlite({ ruta: EN_MEMORIA });
    const hashes = crearServicioHashes(medios, almacen);
    const ruta = "projects/animal-1/out/animal-1-v2.mp4";
    const archivo = path.join(raiz.raiz, ...ruta.split("/"));
    const fecha = new Date("2030-01-01T00:00:00Z");
    await utimes(archivo, fecha, fecha);
    expect(await hashes.hashArchivo(ruta)).toBe(sha("dos"));

    // Mismo tamaño y misma fecha con otro contenido: solo `sinCache` lo nota.
    await writeFile(archivo, "tre");
    await utimes(archivo, fecha, fecha);
    expect(await hashes.hashArchivo(ruta)).toBe(sha("dos"));
    expect(await hashes.hashArchivo(ruta, { sinCache: true })).toBe(sha("tre"));
    expect(await hashes.hashArchivo(ruta)).toBe(sha("tre"));

    await writeFile(archivo, "más largo");
    expect(await hashes.hashArchivo(ruta)).toBe(sha("más largo"));
    expect(await hashes.hashArchivo("projects/no/hay.mp4")).toBeNull();
    await expect(almacen.transaccion(() => hashes.hashArchivo(ruta))).rejects.toThrow("anidar");
    await almacen.cerrar();
  });
});
