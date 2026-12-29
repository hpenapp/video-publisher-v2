/** Todo evento que escribe el servidor tiene frase en español en la pantalla Actividad. */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { EVENTOS_V2 } from "../../src/web/paginas/frasesBitacora.ts";

const RAIZ = fileURLToPath(new URL("../../src/server/", import.meta.url));

function archivos(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? archivos(path.join(dir, e.name)) : [path.join(dir, e.name)],
  );
}

it("los eventos de bitácora escritos por el servidor coinciden con los de la tabla", () => {
  const escritos = new Set<string>();
  for (const archivo of archivos(RAIZ).filter((a) => a.endsWith(".ts"))) {
    const texto = readFileSync(archivo, "utf8");
    for (const m of texto.matchAll(/(?:\bevento: |registrar\(\s*\w+,\s*)"([a-z][a-z-]*)"/g))
      escritos.add(m[1] as string);
  }
  expect([...escritos].sort()).toEqual([...EVENTOS_V2].sort());
});
