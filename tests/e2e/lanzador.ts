/**
 * Lanza `main.ts` como proceso hijo con una raíz de contenido y una base temporales, entorno
 * limpio y la guardia de red. Lo usan el `globalSetup` (puerto 8791) y los specs que necesitan
 * otra instancia (guion del simulador, LAN). Nunca toca `../content-creator`.
 */
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { abrirAlmacenSqlite } from "../../src/server/almacen/sqlite.ts";
import type { Raiz } from "../apoyo/raiz.ts";
import { crearRaizReal } from "../apoyo/raiz-real.ts";

const RAIZ_REPO = fileURLToPath(new URL("../../", import.meta.url));
const SENSIBLE = /^(YOUTUBE_|META_|TIKTOK_|VP_)|^CONTENT_CREATOR_ROOT$/i;
const precarga = (nombre: string) =>
  pathToFileURL(path.join(RAIZ_REPO, "tests", "apoyo", nombre)).href;

/** El entorno heredado sin credenciales ni configuración propia (no se imprime en ningún sitio). */
function entornoLimpio(): Record<string, string> {
  return Object.fromEntries(
    Object.entries(process.env).filter(
      (par): par is [string, string] => par[1] !== undefined && !SENSIBLE.test(par[0]),
    ),
  );
}

export interface OpcionesServidor {
  puerto: number;
  /** Dirección de escucha (`VP_HOST`); por defecto la local. */
  host?: string;
  clave?: string;
  hostsPermitidos?: string;
  /** JSON de `VP_SIMULADOR_GUION`. */
  guion?: string;
  episodios?: number;
  /** Base ya cortada (modo independiente) y sin importar v1: los episodios salen de `out/`. */
  cortado?: boolean;
  /** Argumentos de `main.ts` (p. ej. `--lan`). */
  argumentos?: string[];
}

export interface ServidorLanzado {
  raiz: Raiz;
  url: string;
  /** Salida (stdout + stderr) acumulada del proceso. */
  salida(): string;
  detener(): Promise<void>;
}

async function detenerHijo(hijo: ChildProcessWithoutNullStreams): Promise<void> {
  if (hijo.exitCode !== null || hijo.signalCode !== null) return;
  const fin = once(hijo, "exit");
  hijo.stdin.write("\n"); // En Windows no hay señales entre procesos: la precarga la emula.
  const limite = setTimeout(() => hijo.kill("SIGKILL"), 15_000);
  await fin;
  clearTimeout(limite);
}

/** Entra con la clave y devuelve la cabecera `Cookie` (vacía si no hace falta). */
export async function entrarConClave(url: string, clave?: string): Promise<Record<string, string>> {
  if (!clave) return {};
  const respuesta = await fetch(`${url}/api/sesion`, {
    method: "POST",
    headers: { Origin: url, "Content-Type": "application/json" },
    body: JSON.stringify({ clave }),
  });
  if (!respuesta.ok)
    throw new Error(`No se pudo entrar al servidor de pruebas (${respuesta.status}).`);
  const cookie = respuesta.headers.getSetCookie().map((c) => c.split(";")[0] ?? "");
  return { Cookie: cookie.join("; ") };
}

export async function lanzarServidor(opciones: OpcionesServidor): Promise<ServidorLanzado> {
  const raiz = await crearRaizReal({ episodios: opciones.episodios ?? 16 });
  const datos = path.join(raiz.base, "datos");
  if (opciones.cortado) {
    const almacen = abrirAlmacenSqlite({ ruta: path.join(datos, "video-publisher.sqlite") });
    await almacen.transaccion((tx) => tx.ajustes.guardar("modo", "independiente"));
    await almacen.cerrar();
  }
  const hijo = spawn(
    process.execPath,
    [
      ...["guardia.ts", "cli.ts", "servidor.ts", "simulador.ts"].flatMap((f) => [
        "--import",
        precarga(f),
      ]),
      path.join(RAIZ_REPO, "src", "server", "main.ts"),
      ...(opciones.argumentos ?? []),
    ],
    {
      cwd: RAIZ_REPO,
      env: {
        ...entornoLimpio(),
        PRUEBA_RAIZ: raiz.raiz,
        PRUEBA_DATOS: datos,
        PRUEBA_PUERTO_V1: "1",
        PRUEBA_PUERTO: String(opciones.puerto),
        ...(opciones.host ? { PRUEBA_HOST: opciones.host } : {}),
        ...(opciones.clave ? { PRUEBA_CLAVE: opciones.clave } : {}),
        ...(opciones.hostsPermitidos ? { PRUEBA_HOSTS_PERMITIDOS: opciones.hostsPermitidos } : {}),
        ...(opciones.guion ? { PRUEBA_GUION: opciones.guion } : {}),
      },
    },
  );
  let salida = "";
  for (const flujo of [hijo.stdout, hijo.stderr]) {
    flujo.on("data", (trozo: Buffer) => {
      salida += trozo.toString("utf8");
    });
  }
  const detener = async () => {
    await detenerHijo(hijo);
    await raiz.borrar();
  };

  const host = opciones.host ?? "127.0.0.1";
  const url = `http://${host}:${opciones.puerto}`;
  try {
    const limite = Date.now() + 30_000;
    while (!salida.includes("Servidor listo")) {
      if (hijo.exitCode !== null) throw new Error(`El servidor de pruebas no arrancó:\n${salida}`);
      if (Date.now() > limite)
        throw new Error(`El servidor de pruebas tardó demasiado:\n${salida}`);
      await esperar(50);
    }
    const cabeceras = {
      Origin: url,
      "Content-Type": "application/json",
      ...(await entrarConClave(url, opciones.clave)),
    };
    if (opciones.cortado) return { raiz, url, salida: () => salida, detener };
    const plan = (await (await fetch(`${url}/api/importacion`, { headers: cabeceras })).json()) as {
      digest: string;
    };
    const aplicado = await fetch(`${url}/api/importacion`, {
      method: "POST",
      headers: cabeceras,
      body: JSON.stringify({ digest: plan.digest }),
    });
    if (!aplicado.ok) throw new Error(`La importación de prueba falló (${aplicado.status}).`);
  } catch (error) {
    await detener();
    throw error;
  }
  return { raiz, url, salida: () => salida, detener };
}
