/** Matar el servidor a mitad de una subida y relanzarlo (plan F4 y D3). Siempre en `simulador`. */
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import net from "node:net";
import path from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import type { Red } from "../../src/compartido/redes.ts";
import { abrirAlmacenSqlite } from "../../src/server/almacen/sqlite.ts";
import { aplicar, leerOrigen, planear } from "../../src/server/casos/importar-v1.ts";
import type { EpisodioVista } from "../../src/server/dominio/vista.ts";
import type { Evento, Trabajo } from "../../src/server/puertos/almacen.ts";
import { relojSistema } from "../../src/server/puertos/reloj.ts";
import { entornoLimpio } from "../apoyo/guardia.ts";
import { crearRaiz, type Raiz } from "../apoyo/raiz.ts";

const RAIZ_REPO = fileURLToPath(new URL("../../", import.meta.url));
const precarga = (nombre: string) =>
  pathToFileURL(path.join(RAIZ_REPO, "tests", "apoyo", nombre)).href;
const ID = "ep09-animal-9";
const ESPERA = 60_000;

const hijos: ChildProcessWithoutNullStreams[] = [];
const raices: Raiz[] = [];

async function matar(hijo: ChildProcessWithoutNullStreams) {
  if (hijo.exitCode !== null || hijo.signalCode !== null) return;
  const fin = once(hijo, "exit");
  hijo.kill("SIGKILL");
  await fin;
}

afterEach(async () => {
  for (const hijo of hijos.splice(0)) await matar(hijo);
  for (const raiz of raices.splice(0)) await raiz.borrar();
});

async function puertoLibre(): Promise<number> {
  const servidor = net.createServer().listen(0, "127.0.0.1");
  await once(servidor, "listening");
  const { port } = servidor.address() as net.AddressInfo;
  servidor.close();
  await once(servidor, "close");
  return port;
}

async function montar(guion: string) {
  const raiz = await crearRaiz({ episodios: 9 });
  raices.push(raiz);
  const datos = path.join(raiz.base, "datos");
  const almacen = abrirAlmacenSqlite({ ruta: path.join(datos, "video-publisher.sqlite") });
  const origen = await leerOrigen(raiz.raiz);
  await aplicar(await almacen.leer((tx) => planear(origen, tx)), almacen, relojSistema);
  await almacen.cerrar();

  return async function lanzar() {
    const puerto = await puertoLibre();
    const hijo = spawn(
      process.execPath,
      [
        ...["guardia.ts", "cli.ts", "servidor.ts", "simulador.ts"].flatMap((f) => [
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
          PRUEBA_GUION: guion,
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
    while (!salida.includes("Servidor listo")) {
      if (hijo.exitCode !== null) throw new Error(`El servidor no arrancó:\n${salida}`);
      await esperar(20);
    }

    const base = `http://127.0.0.1:${puerto}`;
    const leer = async <T>(url: string) => (await (await fetch(`${base}${url}`)).json()) as T;
    const enviar = (url: string, cuerpo: object, cabeceras: Record<string, string> = {}) =>
      fetch(`${base}${url}`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: base, ...cabeceras },
        body: JSON.stringify(cuerpo),
      });
    const vista = () => leer<EpisodioVista>(`/api/episodios/${ID}`);
    return {
      hijo,
      salida: () => salida,
      vista,
      enviar,
      trabajos: async () =>
        (await leer<{ trabajos: Trabajo[] }>("/api/trabajos")).trabajos.toSorted((a, b) =>
          a.creadoEn.localeCompare(b.creadoEn),
        ),
      iniciadas: async () =>
        (await leer<{ eventos: Evento[] }>("/api/bitacora?evento=subida-iniciada")).eventos.length,
      async aprobar() {
        const { version, huellaActual } = await vista();
        const respuesta = await enviar(`/api/episodios/${ID}/aprobar`, {
          version,
          huella: huellaActual,
          textoDelSi: "sí",
        });
        expect(respuesta.status).toBe(200);
      },
      publicar: async (redes: Red[], clave: string = randomUUID()) =>
        enviar(
          `/api/episodios/${ID}/publicar`,
          { redes, inmediato: false, huella: (await vista()).huellaActual },
          { "idempotency-key": clave },
        ),
    };
  };
}

type Servidor = Awaited<ReturnType<Awaited<ReturnType<typeof montar>>>>;

async function hasta(servidor: Servidor, condicion: (trabajos: Trabajo[]) => boolean) {
  for (;;) {
    const trabajos = await servidor.trabajos();
    if (condicion(trabajos)) return trabajos;
    await esperar(20);
  }
}

const terminados = (trabajos: Trabajo[]) =>
  trabajos.every((t) => t.estado !== "pendiente" && t.estado !== "en_curso");

describe("caída del servidor", () => {
  it(
    "después del punto sin retorno queda incierto y no se reintenta solo",
    async () => {
      const lanzar = await montar('{"youtube":"colgado"}');
      const primero = await lanzar();
      await primero.aprobar();
      const clave = randomUUID();
      expect((await primero.publicar(["youtube", "tiktok"], clave)).status).toBe(202);
      const antes = await hasta(primero, (t) => t[0]?.puntoSinRetorno === true);
      expect(antes.map((t) => t.estado)).toEqual(["en_curso", "pendiente"]);
      await matar(primero.hijo);

      const segundo = await lanzar();
      const despues = await segundo.trabajos();
      expect(despues.map((t) => [t.red, t.estado])).toEqual([
        ["youtube", "incierto"],
        ["tiktok", "fallido"],
      ]);
      expect(despues[0]?.idRemoto).toBe(antes[0]?.idRemoto);
      const { redes } = await segundo.vista();
      expect(redes.youtube.estado).toBe("error");
      expect(redes.youtube.ultimoError).toContain("Revisa la plataforma antes de reintentar.");
      expect(redes.tiktok.estado).toBe("aprobado");

      // Cero llamadas nuevas: nada vuelve a empezar solo.
      await esperar(1500);
      expect(await segundo.trabajos()).toEqual(despues);
      expect(await segundo.iniciadas()).toBe(1);
      expect(segundo.salida()).not.toContain("CONEXION-SALIENTE");

      expect((await segundo.publicar(["youtube"])).status).toBe(409);
      expect((await segundo.publicar(["youtube", "tiktok"], clave)).status).toBe(202);
      expect(await segundo.trabajos()).toHaveLength(2);

      const restablecer = await segundo.enviar(`/api/episodios/${ID}/redes/youtube/restablecer`, {
        confirmado: true,
      });
      expect(restablecer.status).toBe(200);
      expect((await segundo.publicar(["youtube"])).status).toBe(202);
    },
    ESPERA,
  );

  it(
    "antes del punto queda fallido y se puede reintentar",
    async () => {
      const lanzar = await montar("");
      const primero = await lanzar();
      await primero.aprobar();
      expect((await primero.publicar(["youtube"])).status).toBe(202);
      const antes = await hasta(primero, (t) => t[0]?.estado === "en_curso");
      expect(antes[0]?.puntoSinRetorno).toBe(false);
      await matar(primero.hijo);

      const segundo = await lanzar();
      const [trabajo] = await segundo.trabajos();
      expect(trabajo).toMatchObject({
        estado: "fallido",
        puntoSinRetorno: false,
        error: "Interrumpido antes de subir.",
      });
      expect((await segundo.vista()).redes.youtube).toMatchObject({
        estado: "aprobado",
        idRemoto: null,
        ultimoError: "Interrumpido antes de subir.",
      });

      expect((await segundo.publicar(["youtube"])).status).toBe(202);
      const final = await hasta(segundo, terminados);
      expect(final.map((t) => t.estado)).toEqual(["fallido", "exito"]);
      expect(segundo.salida()).not.toContain("CONEXION-SALIENTE");
    },
    ESPERA,
  );
});
