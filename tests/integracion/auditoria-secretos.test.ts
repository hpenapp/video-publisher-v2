/**
 * Auditoría de secretos (plan F7): con credenciales centinela inventadas en el entorno del
 * servidor, se recorre la API, se fuerzan errores y se busca cada centinela en las respuestas
 * (cuerpo y cabeceras), la salida del proceso, los archivos de la base y el compilado del
 * frontend. Ninguna debe aparecer.
 *
 * Limitaciones: el servidor corre en modo `simulador` (con `real` los adaptadores tocarían la
 * red, que la guardia bloquea), así que los mensajes de error de las plataformas reales no se
 * recorren aquí (los cubren `publicadores.test.ts` y `publicar.test.ts` con plataformas falsas).
 * Y en el compilado Vite solo expone variables `VITE_*`: la prueba demuestra que ninguna
 * credencial entra al bundle, no que no pudiera hacerlo si alguien las renombrara a `VITE_*`.
 */
import { type ChildProcessWithoutNullStreams, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { entornoLimpio } from "../apoyo/guardia.ts";
import { crearRaiz, type Raiz } from "../apoyo/raiz.ts";

const RAIZ_REPO = fileURLToPath(new URL("../../", import.meta.url));
const precarga = (nombre: string) =>
  pathToFileURL(path.join(RAIZ_REPO, "tests", "apoyo", nombre)).href;

/** Credenciales falsas: cualquiera que se vea en una salida es una fuga. */
const CENTINELAS: Record<string, string> = {
  YOUTUBE_CLIENT_ID: "CENTINELA-yt-id-7f3a9c1e",
  YOUTUBE_CLIENT_SECRET: "CENTINELA-yt-secreto-5b2d8e40",
  YOUTUBE_REFRESH_TOKEN: "CENTINELA-yt-refresco-91c7a0d3",
  META_PAGE_ID: "CENTINELA-meta-pagina-4410e6aa",
  META_IG_USER_ID: "CENTINELA-meta-ig-0d9b72f5",
  META_PAGE_ACCESS_TOKEN: "CENTINELA-meta-token-c3e18b66",
  TIKTOK_ACCESS_TOKEN: "CENTINELA-tt-acceso-28ad5f19",
  TIKTOK_CLIENT_KEY: "CENTINELA-tt-clave-b60f4e72",
  TIKTOK_CLIENT_SECRET: "CENTINELA-tt-secreto-e7195c0b",
  TIKTOK_REFRESH_TOKEN: "CENTINELA-tt-refresco-3a8d60f4",
  ZERNIO_API_KEY: "CENTINELA-zernio-clave-6d41b9e2",
};
const CLAVE_ACCESO = "CENTINELA-clave-acceso-d41f90b7";
const TODOS = [...Object.values(CENTINELAS), CLAVE_ACCESO];

const limpiezas: Array<() => Promise<void>> = [];
afterAll(async () => {
  for (const limpiar of limpiezas.splice(0)) await limpiar();
});

async function puertoLibre(): Promise<number> {
  const servidor = net.createServer().listen(0, "127.0.0.1");
  await once(servidor, "listening");
  const { port } = servidor.address() as net.AddressInfo;
  servidor.close();
  await once(servidor, "close");
  return port;
}

async function leerTodo(carpeta: string): Promise<string> {
  const entradas = await readdir(carpeta, { recursive: true, withFileTypes: true });
  const partes = await Promise.all(
    entradas
      .filter((e) => e.isFile())
      .map(async (e) => (await readFile(path.join(e.parentPath, e.name))).toString("latin1")),
  );
  return partes.join("\n");
}

function fugas(texto: string): string[] {
  return TODOS.filter((valor) => texto.includes(valor));
}

describe("auditoría de secretos con centinelas", () => {
  it("el servidor no deja ningún centinela en respuestas, salida ni base", {
    timeout: 60_000,
  }, async () => {
    const raiz: Raiz = await crearRaiz({ episodios: 2 });
    limpiezas.push(() => raiz.borrar());
    const datos = path.join(raiz.base, "datos");
    const puerto = await puertoLibre();
    const hijo: ChildProcessWithoutNullStreams = spawn(
      process.execPath,
      [
        ...["guardia.ts", "cli.ts", "servidor.ts", "simulador.ts", "centinelas.ts"].flatMap((f) => [
          "--import",
          precarga(f),
        ]),
        path.join(RAIZ_REPO, "src", "server", "main.ts"),
      ],
      {
        cwd: RAIZ_REPO,
        env: {
          ...entornoLimpio(),
          PRUEBA_RAIZ: raiz.raiz,
          PRUEBA_DATOS: datos,
          PRUEBA_PUERTO_V1: "1",
          PRUEBA_PUERTO: String(puerto),
          PRUEBA_CLAVE: CLAVE_ACCESO,
          PRUEBA_CENTINELAS: JSON.stringify(CENTINELAS),
        },
      },
    );
    let salida = "";
    for (const flujo of [hijo.stdout, hijo.stderr]) {
      flujo.on("data", (trozo: Buffer) => {
        salida += trozo.toString("utf8");
      });
    }
    limpiezas.push(async () => {
      if (hijo.exitCode === null && hijo.signalCode === null) {
        const fin = once(hijo, "exit");
        hijo.kill("SIGKILL");
        await fin;
      }
    });
    while (!salida.includes("Servidor listo")) {
      if (hijo.exitCode !== null) throw new Error(`El servidor no arrancó:\n${salida}`);
      await esperar(50);
    }

    const base = `http://127.0.0.1:${puerto}`;
    const recogido: string[] = [];
    let cookie = "";
    async function pedir(
      metodo: string,
      ruta: string,
      opciones: { cuerpo?: string; tipo?: string; sinOrigen?: boolean } = {},
    ) {
      const respuesta = await fetch(`${base}${ruta}`, {
        method: metodo,
        headers: {
          ...(opciones.sinOrigen ? {} : { Origin: base }),
          ...(opciones.tipo === undefined
            ? { "Content-Type": "application/json" }
            : { "Content-Type": opciones.tipo }),
          ...(cookie ? { Cookie: cookie } : {}),
        },
        body: opciones.cuerpo,
      });
      const cuerpo = await respuesta.text();
      recogido.push(
        `${metodo} petición n.º ${recogido.length + 1} → ${respuesta.status}\n${[...respuesta.headers].map(([k, v]) => `${k}: ${v}`).join("\n")}\n${cuerpo}`,
      );
      return { respuesta, cuerpo };
    }

    // Sin sesión y con clave equivocada (la clave real nunca debe volver).
    await pedir("GET", "/api/episodios");
    await pedir("POST", "/api/sesion", {
      cuerpo: JSON.stringify({ clave: `${CLAVE_ACCESO}-mal` }),
    });
    const entrada = await pedir("POST", "/api/sesion", {
      cuerpo: JSON.stringify({ clave: CLAVE_ACCESO }),
    });
    expect(entrada.respuesta.status).toBeLessThan(300);
    cookie = (entrada.respuesta.headers.getSetCookie()[0] ?? "").split(";")[0] ?? "";
    expect(cookie).toMatch(/^vp_sesion=/);

    // Recorrido de la API con sesión.
    const episodios = JSON.parse((await pedir("GET", "/api/episodios")).cuerpo) as {
      episodios: { id: string; version: number }[];
    };
    const id = episodios.episodios[0]?.id ?? "";
    for (const ruta of [
      "/api/salud",
      "/api/sesion",
      "/api/config",
      `/api/episodios/${id}`,
      "/api/trabajos",
      "/api/trabajos?abiertos=1",
      "/api/resumen",
      "/api/bitacora",
      "/api/conexiones",
      "/api/importacion",
      "/api/descubrimiento",
      `/media/${id}/video`,
      `/media/${id}/portada`,
    ]) {
      await pedir("GET", ruta);
    }
    await pedir("POST", "/api/conexiones/comprobar", { cuerpo: "{}" });
    await pedir("POST", `/api/episodios/${id}/simular`, {
      cuerpo: JSON.stringify({ redes: ["youtube"] }),
    });

    // Errores forzados, con el centinela dentro de la ruta, la consulta, el cuerpo y las cabeceras.
    const c = CENTINELAS.META_PAGE_ACCESS_TOKEN ?? "";
    await pedir("GET", `/api/episodios/${c}`);
    await pedir("GET", `/api/${c}?access_token=${c}&clave=${CLAVE_ACCESO}`);
    await pedir("GET", `/media/${c}/video`);
    await pedir("GET", `/media/${id}/${c}`);
    await pedir("POST", `/api/episodios/${id}/aprobar`, { cuerpo: `{"version": "${c}"` });
    await pedir("POST", `/api/episodios/${id}/aprobar`, {
      cuerpo: JSON.stringify({ version: c, huella: c, textoDelSi: c, extra: CLAVE_ACCESO }),
    });
    await pedir("PUT", `/api/episodios/${id}`, {
      cuerpo: JSON.stringify({ version: c, redes: { [c]: { texto: c } } }),
    });
    await pedir("POST", `/api/episodios/${id}/publicar`, {
      cuerpo: JSON.stringify({ redes: [c], inmediato: c, huella: c }),
    });
    await pedir("POST", "/api/alertas/descartar", { cuerpo: JSON.stringify({ clave: 7 }) });
    await pedir("POST", "/api/reprogramar", { cuerpo: JSON.stringify({ ids: [c], modo: c }) });
    await pedir("POST", "/api/sesion", { cuerpo: `no es json ${c}` });
    await pedir("POST", `/api/episodios/${id}/aprobar`, { cuerpo: c, tipo: "text/plain" });
    await pedir("POST", "/api/conexiones/comprobar", { cuerpo: "{}", sinOrigen: true });
    await pedir("POST", "/api/episodios", { cuerpo: "x".repeat(300_000) });
    await pedir("DELETE", "/api/sesion");

    const respuestas = recogido.join("\n=====\n");
    expect(
      recogido.filter((r) => fugas(r).length > 0).map((r) => r.split("\n")[0]),
      "peticiones cuya respuesta contiene un centinela",
    ).toEqual([]);
    expect(fugas(respuestas), "centinelas en respuestas HTTP").toEqual([]);
    expect(fugas(salida), "centinelas en la salida del servidor").toEqual([]);

    // Apagado ordenado y búsqueda en todos los archivos de datos (base, WAL, respaldos, candado).
    hijo.stdin.write("apagar\n");
    await once(hijo, "exit");
    expect(fugas(salida), "centinelas en la salida final").toEqual([]);
    const enDatos = await leerTodo(datos);
    expect(fugas(enDatos), "centinelas en la carpeta de datos").toEqual([]);
  });

  it("el compilado del frontend no contiene ningún centinela aunque estén en el entorno de la compilación", {
    timeout: 120_000,
  }, async () => {
    const destino = await mkdtemp(path.join(os.tmpdir(), "vp-dist-"));
    limpiezas.push(() => rm(destino, { recursive: true, force: true }));
    const vite = path.join(RAIZ_REPO, "node_modules", "vite", "bin", "vite.js");
    const resultado = spawnSync(
      process.execPath,
      [vite, "build", "--outDir", destino, "--emptyOutDir"],
      {
        cwd: RAIZ_REPO,
        env: { ...entornoLimpio(), ...CENTINELAS, VP_ACCESO_CLAVE: CLAVE_ACCESO },
        encoding: "utf8",
      },
    );
    expect(resultado.status, `${resultado.stdout}\n${resultado.stderr}`).toBe(0);
    const compilado = await leerTodo(destino);
    expect(compilado.length).toBeGreaterThan(10_000);
    expect(fugas(compilado), "centinelas en dist/").toEqual([]);
    expect(
      fugas(`${resultado.stdout}\n${resultado.stderr}`),
      "centinelas en el log de compilación",
    ).toEqual([]);
  });
});
