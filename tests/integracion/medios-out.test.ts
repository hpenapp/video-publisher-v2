import { mkdir, symlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { text } from "node:stream/consumers";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { carpetasProtegidas, exigirFuera } from "../../src/server/casos/rutas-protegidas.ts";
import { RutaProhibida } from "../../src/server/dominio/errores.ts";
import { crearMediosDisco } from "../../src/server/medios/disco.ts";
import type { AlmacenMedios } from "../../src/server/puertos/medios.ts";
import { crearRaiz, type Raiz } from "../apoyo/raiz.ts";

let raiz: Raiz;
let medios: AlmacenMedios;

beforeAll(async () => {
  raiz = await crearRaiz({ episodios: 1 });
  medios = crearMediosDisco(raiz.raiz);
  for (const carpeta of ["120-trex", "10-lobo", "2-oso", "001-leon"]) {
    await raiz.escribir(`out/${carpeta}/${carpeta}-v1.mp4`, carpeta);
  }
  await raiz.escribir("out/001-leon/001-leon-v10.mp4", "diez");
  await raiz.escribir("out/001-leon/001-leon-v2.mp4", "dos");
  await raiz.escribir("out/001-leon/portada-001-leon-1080x1920.png", "portada");
  await raiz.escribir("out/001-leon/otro-v3.mp4", "ajeno");
  await raiz.escribir("out/001-leon/notas.txt", "no");
  await raiz.escribir("out/sin-numero/sin-numero-v1.mp4", "no");
  await raiz.escribir("out/000-cero/000-cero-v1.mp4", "no");
  await raiz.escribir("out/suelto-v1.mp4", "no");

  const fuera = path.join(raiz.base, "fuera");
  await mkdir(fuera, { recursive: true });
  await writeFile(path.join(fuera, "003-escape-v1.mp4"), "secreto");
  await symlink(fuera, path.join(raiz.raiz, "out", "003-escape"), "junction");
});
afterAll(() => raiz.borrar());

describe("medios en out/", () => {
  it("lista en orden numérico de carpeta y de versión", async () => {
    const { videos, portadas } = await medios.listar();
    expect(videos.filter((v) => v.ruta.startsWith("out/")).map((v) => v.ruta)).toEqual([
      "out/001-leon/001-leon-v1.mp4",
      "out/001-leon/001-leon-v2.mp4",
      "out/001-leon/001-leon-v10.mp4",
      "out/2-oso/2-oso-v1.mp4",
      "out/10-lobo/10-lobo-v1.mp4",
      "out/120-trex/120-trex-v1.mp4",
    ]);
    expect(portadas.map((p) => p.ruta)).toContain("out/001-leon/portada-001-leon-1080x1920.png");
    expect(videos.some((v) => v.ruta.startsWith("projects/"))).toBe(true);
  });

  it("abre video y portada", async () => {
    expect(await text(await medios.abrir("out/001-leon/001-leon-v2.mp4"))).toBe("dos");
    expect(await medios.info("out/001-leon/portada-001-leon-1080x1920.png")).toMatchObject({
      tipo: "image/png",
    });
  });

  it.each([
    "out/suelto-v1.mp4",
    "out/001-leon/sub/x.mp4",
    "out/../x.mp4",
    "out/001-leon/../../../fuera/003-escape-v1.mp4",
    "out/.. /x.mp4",
    "out\\001-leon\\001-leon-v1.mp4",
    "out/001-leon/001-leon-v1.mp4:flujo.png",
    "out/001-leon/notas.txt",
    "OUT/001-leon/001-leon-v1.mp4",
    "outro/001-leon/001-leon-v1.mp4",
  ])("prohíbe «%s»", async (ruta) => {
    await expect(medios.info(ruta)).rejects.toThrow(RutaProhibida);
    await expect(medios.abrir(ruta)).rejects.toThrow(RutaProhibida);
  });

  it("prohíbe una junction de out/ que sale de la raíz", async () => {
    await expect(medios.info("out/003-escape/003-escape-v1.mp4")).rejects.toThrow(RutaProhibida);
  });

  it("out/ es de solo lectura", async () => {
    const protegidas = carpetasProtegidas(raiz.raiz);
    await expect(
      exigirFuera(path.join(raiz.raiz, "out", "001-leon", "x.json"), protegidas),
    ).rejects.toMatchObject({ codigo: "ruta_prohibida" });
  });
});
