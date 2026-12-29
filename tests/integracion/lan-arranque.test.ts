/**
 * `npm run lan` (`main.ts --lan`, equivale a `VP_HOST=0.0.0.0`). Solo se prueban los rechazos:
 * jamás se deja un servidor escuchando en todas las interfaces desde una prueba.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { entornoLimpio } from "../apoyo/guardia.ts";
import { crearRaiz, type Raiz } from "../apoyo/raiz.ts";

const RAIZ_REPO = fileURLToPath(new URL("../../", import.meta.url));
const precarga = (nombre: string) =>
  pathToFileURL(path.join(RAIZ_REPO, "tests", "apoyo", nombre)).href;

let raiz: Raiz | undefined;
afterEach(async () => {
  await raiz?.borrar();
  raiz = undefined;
});

async function lanzarLan(extra: Record<string, string>) {
  raiz = await crearRaiz({ episodios: 1 });
  return spawnSync(
    process.execPath,
    [
      ...["guardia.ts", "cli.ts", "servidor.ts"].flatMap((f) => ["--import", precarga(f)]),
      path.join(RAIZ_REPO, "src", "server", "main.ts"),
      "--lan",
    ],
    {
      cwd: RAIZ_REPO,
      encoding: "utf8",
      timeout: 20_000,
      env: {
        ...entornoLimpio(),
        PRUEBA_RAIZ: raiz.raiz,
        PRUEBA_DATOS: path.join(raiz.base, "datos"),
        PRUEBA_PUERTO_V1: "1",
        PRUEBA_PUERTO: "8794",
        ...extra,
      },
    },
  );
}

describe("npm run lan", () => {
  it("el script de package.json es `node --env-file-if-exists=.env src/server/main.ts --lan`", () => {
    const paquete = JSON.parse(readFileSync(path.join(RAIZ_REPO, "package.json"), "utf8")) as {
      scripts: Record<string, string>;
    };
    expect(paquete.scripts.lan).toBe("node --env-file-if-exists=.env src/server/main.ts --lan");
  });

  it("sin VP_ACCESO_CLAVE no arranca: sale con 1 y explica por qué", async () => {
    const resultado = await lanzarLan({});
    expect(resultado.status).toBe(1);
    expect(resultado.stderr).toContain("VP_ACCESO_CLAVE");
    expect(resultado.stdout).not.toContain("Servidor listo");
  });

  it("con clave pero sin VP_HOSTS_PERMITIDOS tampoco arranca", async () => {
    const resultado = await lanzarLan({ PRUEBA_CLAVE: "clave-de-prueba-lan-123" });
    expect(resultado.status).toBe(1);
    expect(resultado.stderr).toContain("VP_HOSTS_PERMITIDOS");
    expect(resultado.stdout).not.toContain("Servidor listo");
  });
});
