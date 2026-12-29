/** `main.ts` como proceso real, con la guardia y un entorno limpio. */
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { entornoLimpio } from "../apoyo/guardia.ts";
import { crearRaiz, type Raiz } from "../apoyo/raiz.ts";

const RAIZ_REPO = fileURLToPath(new URL("../../", import.meta.url));
const precarga = (nombre: string) =>
  pathToFileURL(path.join(RAIZ_REPO, "tests", "apoyo", nombre)).href;
const ESPERA = 30_000;

const hijos: ChildProcessWithoutNullStreams[] = [];
const raices: Raiz[] = [];

afterEach(async () => {
  for (const hijo of hijos.splice(0)) await matar(hijo);
  for (const raiz of raices.splice(0)) await raiz.borrar();
});

async function matar(hijo: ChildProcessWithoutNullStreams) {
  if (hijo.exitCode !== null || hijo.signalCode !== null) return;
  const fin = once(hijo, "exit");
  hijo.kill("SIGKILL");
  await fin;
}

async function puertoLibre(): Promise<number> {
  const servidor = net.createServer().listen(0, "127.0.0.1");
  await once(servidor, "listening");
  const { port } = servidor.address() as net.AddressInfo;
  servidor.close();
  await once(servidor, "close");
  return port;
}

async function montar() {
  const raiz = await crearRaiz({ episodios: 1 });
  raices.push(raiz);
  const datos = path.join(raiz.base, "datos");
  const candado = path.join(datos, "servidor.lock");

  function lanzar(puerto: number, argumentos: string[] = [], extra: Record<string, string> = {}) {
    const hijo = spawn(
      process.execPath,
      [
        ...["guardia.ts", "cli.ts", "servidor.ts"].flatMap((f) => ["--import", precarga(f)]),
        path.join(RAIZ_REPO, "src", "server", "main.ts"),
        ...argumentos,
      ],
      {
        cwd: RAIZ_REPO,
        env: {
          ...entornoLimpio(),
          PRUEBA_RAIZ: raiz.raiz,
          PRUEBA_DATOS: datos,
          PRUEBA_PUERTO_V1: "1",
          PRUEBA_PUERTO: String(puerto),
          ...extra,
        },
      },
    );
    hijos.push(hijo);
    let salida = "";
    for (const flujo of [hijo.stdout, hijo.stderr]) {
      flujo.on("data", (trozo: Buffer) => {
        salida += trozo.toString("utf8");
      });
    }
    const fin = once(hijo, "close").then(([codigo]) => codigo as number | null);
    const listo = async () => {
      while (!salida.includes("Servidor listo")) {
        if (hijo.exitCode !== null) throw new Error(`El servidor no arrancó:\n${salida}`);
        await esperar(50);
      }
    };
    return { hijo, listo, fin, salida: () => salida };
  }

  return { raiz, datos, candado, lanzar };
}

describe("main.ts", () => {
  it(
    "responde /api/salud, bloquea una segunda instancia y se apaga en orden",
    async () => {
      const { raiz, candado, lanzar } = await montar();
      const arbol = await raiz.huellaArbol();
      const puerto = await puertoLibre();
      const primera = lanzar(puerto);
      await primera.listo();

      const salud = await fetch(`http://127.0.0.1:${puerto}/api/salud`);
      expect(salud.status).toBe(200);
      expect(await salud.json()).toEqual({ ok: true });
      expect(await readFile(candado, "utf8")).toBe(String(primera.hijo.pid));

      const segunda = lanzar(await puertoLibre());
      expect(await segunda.fin).toBe(1);
      expect(segunda.salida()).toContain("servidor.lock");
      expect(segunda.salida()).not.toContain("Servidor listo");
      expect(await readFile(candado, "utf8")).toBe(String(primera.hijo.pid));

      primera.hijo.stdin.write("apagar\n");
      expect(await primera.fin).toBe(0);
      expect(existsSync(candado)).toBe(false);
      expect(await raiz.huellaArbol()).toBe(arbol);
    },
    ESPERA,
  );

  it(
    "reemplaza el candado de un proceso muerto",
    async () => {
      const { candado, lanzar } = await montar();
      const primera = lanzar(await puertoLibre());
      await primera.listo();
      await matar(primera.hijo);
      expect(existsSync(candado)).toBe(true);

      const segunda = lanzar(await puertoLibre());
      await segunda.listo();
      expect(await readFile(candado, "utf8")).toBe(String(segunda.hijo.pid));
      expect(existsSync(`${candado}.reemplazo`)).toBe(false);
    },
    ESPERA,
  );

  it(
    "no pisa un candado ilegible",
    async () => {
      const { datos, candado, lanzar } = await montar();
      await mkdir(datos, { recursive: true });
      await writeFile(candado, "basura");
      const proceso = lanzar(await puertoLibre());
      expect(await proceso.fin).toBe(1);
      expect(await readFile(candado, "utf8")).toBe("basura");
    },
    ESPERA,
  );

  it(
    "con el puerto ocupado avisa, sale con 1 y suelta el candado",
    async () => {
      const { candado, lanzar } = await montar();
      const ocupante = net.createServer().listen(0, "127.0.0.1");
      await once(ocupante, "listening");
      const { port } = ocupante.address() as net.AddressInfo;
      try {
        const proceso = lanzar(port);
        expect(await proceso.fin).toBe(1);
        expect(proceso.salida()).toContain(`El puerto ${port} está ocupado`);
        expect(existsSync(candado)).toBe(false);
      } finally {
        ocupante.close();
      }
    },
    ESPERA,
  );

  it(
    "--lan sin clave ni hosts no arranca",
    async () => {
      const { datos, lanzar } = await montar();
      const proceso = lanzar(await puertoLibre(), ["--lan"]);
      expect(await proceso.fin).toBe(1);
      expect(proceso.salida()).toContain("VP_ACCESO_CLAVE");
      expect(existsSync(datos)).toBe(false);
    },
    ESPERA,
  );

  it(
    "se niega a guardar sus datos dentro del contenido",
    async () => {
      const { raiz, lanzar } = await montar();
      const dentro = path.join(raiz.raiz, "datos");
      const proceso = lanzar(await puertoLibre(), [], { PRUEBA_DATOS: dentro });
      expect(await proceso.fin).toBe(1);
      expect(proceso.salida()).toContain("solo lectura");
      expect(existsSync(dentro)).toBe(false);
    },
    ESPERA,
  );

  it(
    "con VP_HOST=::1 anuncia la dirección enlazada",
    async () => {
      const { lanzar } = await montar();
      const puerto = await puertoLibre();
      const proceso = lanzar(puerto, [], { PRUEBA_HOST: "::1" });
      await proceso.listo();
      expect(proceso.salida()).toContain(`Servidor listo en http://[::1]:${puerto}`);
    },
    ESPERA,
  );

  it(
    "si otro arranque tiene el turno de reemplazo, no toca el candado",
    async () => {
      const { datos, candado, lanzar } = await montar();
      await mkdir(datos, { recursive: true });
      // PID imposible: el candado parece de un proceso muerto.
      await writeFile(candado, "999999999");
      await writeFile(`${candado}.reemplazo`, "1");
      const proceso = lanzar(await puertoLibre());
      expect(await proceso.fin).toBe(1);
      expect(await readFile(candado, "utf8")).toBe("999999999");
      expect(await readFile(`${candado}.reemplazo`, "utf8")).toBe("1");
    },
    ESPERA,
  );
});
