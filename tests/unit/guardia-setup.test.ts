/**
 * Comprueba que `setupFiles` de `vitest.config.ts` instala la guardia: este archivo no la
 * importa. Se relanza a sí mismo con variables sensibles inventadas para ver que las borra.
 */
import { execFile } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

const RAIZ = fileURLToPath(new URL("../../", import.meta.url));
const CANARIOS = ["VP_CANARIO", "META_CANARIO", "CONTENT_CREATOR_ROOT"];
const BLOQUEO = { name: "ErrorRedBloqueada" };

describe("guardia instalada por setupFiles", () => {
  it("bloquea la red externa", async () => {
    await expect(fetch("http://externo.invalid/")).rejects.toMatchObject(BLOQUEO);
    expect(() => net.connect(443, "192.0.2.1")).toThrow("Guardia de pruebas");
  });

  it("deja el entorno sin variables sensibles", async () => {
    for (const nombre of CANARIOS) expect(process.env[nombre]).toBeUndefined();
    if (process.env.PRUEBA_CANARIOS === "puestos") return;

    const vitest = path.join(RAIZ, "node_modules", "vitest", "vitest.mjs");
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [vitest, "run", "tests/unit/guardia-setup.test.ts"],
      {
        cwd: RAIZ,
        env: {
          ...process.env,
          PRUEBA_CANARIOS: "puestos",
          ...Object.fromEntries(CANARIOS.map((nombre) => [nombre, "inventado"])),
          NO_COLOR: "1",
        },
      },
    );
    expect(stdout).toMatch(/2 passed/);
  }, 60_000);
});
