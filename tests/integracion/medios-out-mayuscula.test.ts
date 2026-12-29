import { text } from "node:stream/consumers";
import { describe, expect, it } from "vitest";
import { crearMediosDisco } from "../../src/server/medios/disco.ts";
import { crearRaiz } from "../apoyo/raiz.ts";

// Solo en sistemas que no distinguen mayúsculas.
describe.runIf(process.platform === "win32")("carpeta «Out» con mayúscula", () => {
  it("lista y abre sus medios", async () => {
    const raiz = await crearRaiz({ episodios: 0 });
    try {
      await raiz.escribir("Out/001-leon/001-leon-v1.mp4", "uno");
      const medios = crearMediosDisco(raiz.raiz);
      const ruta = "out/001-leon/001-leon-v1.mp4";
      expect((await medios.listar()).videos).toEqual([{ ruta, slug: "001-leon", version: 1 }]);
      expect(await text(await medios.abrir(ruta))).toBe("uno");
    } finally {
      await raiz.borrar();
    }
  });
});
