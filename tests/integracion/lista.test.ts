import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { readdir, readFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { abrirAlmacenSqlite } from "../../src/server/almacen/sqlite.ts";
import { exportarV1 } from "../../src/server/casos/exportar-v1.ts";
import { sha256DeMedio } from "../../src/server/casos/hashes.ts";
import { reenlazarLista, sincronizarLista } from "../../src/server/casos/lista.ts";
import { crearMediosDisco } from "../../src/server/medios/disco.ts";
import type { Almacen } from "../../src/server/puertos/almacen.ts";
import { codigoDe, crearAppPrueba, type OpcionesApp } from "../apoyo/app.ts";
import { AHORA } from "../apoyo/fabricas.ts";
import { entornoLimpio } from "../apoyo/guardia.ts";
import { publicacionMd } from "../apoyo/publicacion-md.ts";
import { crearRaiz, type Raiz } from "../apoyo/raiz.ts";
import { crearTrabajo } from "./almacen.contrato.ts";

const nombreDe = (numero: number) => `${String(numero).padStart(3, "0")}-animal-${numero}`;
const videoDe = (carpeta: string, version = 1) => `out/${carpeta}/${carpeta}-v${version}.mp4`;
const portadaDe = (carpeta: string) => `out/${carpeta}/portada-${carpeta}-1080x1920.png`;

interface Carpeta {
  video?: string | null;
  portada?: string | null;
  md?: string | null;
}

async function carpetaDeSalida(raiz: Raiz, numero: number, cambios: Carpeta = {}) {
  const {
    video = `video ficticio ${numero}`,
    portada = `portada ficticia ${numero}`,
    md = publicacionMd(numero),
  } = cambios;
  const carpeta = nombreDe(numero);
  if (video !== null) await raiz.escribir(videoDe(carpeta), video);
  if (portada !== null) await raiz.escribir(portadaDe(carpeta), portada);
  if (md !== null) await raiz.escribir(`out/${carpeta}/publicacion.md`, md);
  return carpeta;
}

const cortarEn = (almacen: Almacen) =>
  almacen.transaccion((tx) => tx.ajustes.guardar("modo", "independiente"));

async function montar(opciones: OpcionesApp & { cortado?: boolean } = {}) {
  const app = await crearAppPrueba(opciones);
  const medios = crearMediosDisco(app.raiz.raiz);
  const deps = {
    almacen: app.almacen,
    medios,
    hash: (ruta: string) => sha256DeMedio(medios, ruta),
    reloj: { ahora: () => AHORA },
  };
  const episodios = () => app.almacen.leer((tx) => tx.episodios.listar());
  const cortar = () => cortarEn(app.almacen);
  if (opciones.cortado) await cortar();
  return { ...app, deps, episodios, cortar };
}

describe("sincronizar con out/", () => {
  it("lleva a «Por revisar» (sin crear episodios) con textos, última versión, portada y fecha", async () => {
    const { raiz, deps, episodios, eventos, almacen } = await montar({
      episodios: 2,
      cortado: true,
    });
    const salida = "- Salida: 2030-03-01 08:00";
    await carpetaDeSalida(raiz, 19, {
      md: publicacionMd(19, { vinietas: ["- Confirmado: sí", salida] }),
    });
    await raiz.escribir(videoDe(nombreDe(19), 2), "segunda");
    await carpetaDeSalida(raiz, 20);
    const arbol = await raiz.huellaArbol();

    const previa = await sincronizarLista(deps, { aplicar: false });
    expect(previa).toMatchObject({ nuevos: ["ep19-animal-19", "ep20-animal-20"], porRevisar: 2 });
    expect(await almacen.leer((tx) => tx.entrantes.listar())).toEqual([]);

    const resultado = await sincronizarLista(deps, { aplicar: true });

    expect(resultado).toMatchObject({
      nuevos: previa.nuevos,
      porRevisar: 2,
      devueltos: 0,
      errores: [],
    });
    expect(await episodios()).toHaveLength(2);
    const [primero, segundo] = await almacen.leer((tx) => tx.entrantes.listar());
    expect(primero).toMatchObject({
      id: "ep19-animal-19",
      numero: 19,
      video: videoDe(nombreDe(19), 2),
      portada: portadaDe(nombreDe(19)),
      fechaPropuesta: "2030-03-01T08:00:00-06:00",
      estado: "por_revisar",
      nota: null,
      datos: { madeForKids: true, aiDisclosure: false },
    });
    expect(primero?.datos.redes.youtube.titulo).toBe("¿Qué hace este animal? 🦁");
    // Sin `Salida`: el día siguiente al último, a las 15:00.
    expect(segundo?.fechaPropuesta).toBe("2030-03-02T15:00:00-06:00");
    // Solo el evento de la importación de v1: la lista ya no crea episodios.
    expect(await eventos("creacion")).toHaveLength(1);
    expect(await raiz.huellaArbol()).toBe(arbol);
  });

  it("es idempotente y nunca toca un episodio existente", async () => {
    const { raiz, deps, episodios, almacen } = await montar({ episodios: 2, cortado: true });
    await carpetaDeSalida(raiz, 2, { video: "otro" });
    await carpetaDeSalida(raiz, 5);
    await sincronizarLista(deps, { aplicar: true });
    const antes = await episodios();
    const bandeja = await almacen.leer((tx) => tx.entrantes.listar());

    const otra = await sincronizarLista(deps, { aplicar: true });

    expect(otra).toMatchObject({
      nuevos: [],
      retirados: [],
      enCola: 1,
      porRevisar: 1,
      errores: [],
    });
    expect(await episodios()).toEqual(antes);
    expect(await almacen.leer((tx) => tx.entrantes.listar())).toEqual(bandeja);
  });

  it("reporta por carpeta lo mal formado y crea lo demás", async () => {
    const { raiz, deps } = await montar({ episodios: 0, importar: false, cortado: true });
    await carpetaDeSalida(raiz, 1, { md: publicacionMd(1).replace("## TikTok", "## No") });
    await carpetaDeSalida(raiz, 2, { portada: null });
    await carpetaDeSalida(raiz, 3, { video: null });
    await carpetaDeSalida(raiz, 4, { md: null });
    await carpetaDeSalida(raiz, 5, { md: publicacionMd(5, { vinietas: [] }) });
    await carpetaDeSalida(raiz, 6);
    await carpetaDeSalida(raiz, 7);
    await raiz.escribir("out/07-repetido/publicacion.md", publicacionMd(7));

    const resultado = await sincronizarLista(deps, { aplicar: true });

    expect(resultado.nuevos).toEqual(["ep06-animal-6"]);
    expect(resultado.sinConfirmar).toBe(2);
    expect(resultado.errores.map((e) => e.donde).sort()).toEqual([
      "001-animal-1",
      "002-animal-2",
      "003-animal-3",
      "007-animal-7",
      "07-repetido",
    ]);
    expect(JSON.stringify(resultado)).not.toContain(raiz.raiz.replaceAll("\\", "\\\\"));
  });

  it("el botón del Estudio: POST /api/lista lleva los confirmados a la bandeja", async () => {
    const { pedir, raiz, episodios } = await montar({ episodios: 1, cortado: true });
    await carpetaDeSalida(raiz, 4);

    const respuesta = await pedir("POST", "/api/lista", { cuerpo: {} });

    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.json()).toMatchObject({ nuevos: ["ep04-animal-4"], porRevisar: 1 });
    expect(await episodios()).toHaveLength(1);
    expect((await pedir("GET", "/media/entrantes/ep04-animal-4/video")).body).toBe(
      "video ficticio 4",
    );
    const extra = await pedir("POST", "/api/lista", { cuerpo: { aplicar: false } });
    expect([extra.statusCode, codigoDe(extra)]).toEqual([400, "datos_invalidos"]);
  });
});

describe("lo que no debe entrar", () => {
  it("en convivencia no crea nada y explica que hay que cortar", async () => {
    const { raiz, deps, episodios, pedir } = await montar({ episodios: 1 });
    await carpetaDeSalida(raiz, 4);

    const resultado = await sincronizarLista(deps, { aplicar: true });

    expect(resultado).toMatchObject({ nuevos: [], errores: [] });
    expect(resultado.avisos.join()).toContain("npm run corte");
    expect((await pedir("POST", "/api/lista", { cuerpo: {} })).json()).toMatchObject({
      nuevos: [],
    });
    expect(await episodios()).toHaveLength(1);
  });

  it("omite un video que ya tiene otro episodio, también entre las carpetas nuevas", async () => {
    const { raiz, deps, episodios } = await montar({ episodios: 2, cortado: true });
    await carpetaDeSalida(raiz, 5, { video: "video ficticio 2" });
    await carpetaDeSalida(raiz, 6, { video: "repetido" });
    await carpetaDeSalida(raiz, 7, { video: "repetido" });

    const previa = await sincronizarLista(deps, { aplicar: false });
    const resultado = await sincronizarLista(deps, { aplicar: true });

    expect(previa).toEqual(resultado);
    expect(resultado.nuevos).toEqual(["ep06-animal-6"]);
    expect(resultado.errores).toMatchObject([
      { donde: "005-animal-5", motivo: expect.stringContaining("ep02-animal-2") },
      { donde: "007-animal-7", motivo: expect.stringContaining("ep06-animal-6") },
    ]);
    expect(await episodios()).toHaveLength(2);
  });

  it("no crea lo que dice que ya se publicó, y lo reporta", async () => {
    const { raiz, deps, episodios } = await montar({ episodios: 0, cortado: true });
    const vinietas = ["- Confirmado: sí", "- Estado: referencia, no volver a subir"];
    await carpetaDeSalida(raiz, 3, { md: publicacionMd(3, { vinietas }) });

    const resultado = await sincronizarLista(deps, { aplicar: true });

    expect(resultado.errores).toMatchObject([{ donde: "003-animal-3" }]);
    expect(await episodios()).toEqual([]);
  });
});

describe("exportar a v1 después de reenlazar", () => {
  it("devuelve las rutas de projects/ y, si cambió el video, avisa que queda fuera", async () => {
    const banco = await montar();
    const { raiz, deps, almacen, guardado } = banco;
    await carpetaDeSalida(raiz, 9);
    await banco.cortar();
    const original = await guardado(9);
    await reenlazarLista(deps, { aplicar: true });
    const exportar = async (nombre: string) => {
      const salida = path.join(raiz.base, nombre);
      const r = await exportarV1({ almacen, salida, protegidas: [raiz.raiz] });
      const { items } = JSON.parse(await readFile(r.archivo, "utf8")) as {
        items: { id: string; video: string; portada: { archivo: string } }[];
      };
      return { ...r, item: items.find((i) => i.id === banco.idDe(9)) };
    };

    const primera = await exportar("a");

    expect(primera.episodios).toBe(10);
    expect(primera.item).toMatchObject({
      video: original.video,
      portada: { archivo: original.portada },
    });
    expect(primera.avisos).toEqual([expect.stringContaining("rutas originales")]);

    await raiz.escribir(videoDe(nombreDe(9), 2), "otra");
    const cambio = await banco.pedir("PUT", `/api/episodios/${banco.idDe(9)}`, {
      cuerpo: { version: 2, video: videoDe(nombreDe(9), 2) },
    });
    expect(cambio.statusCode).toBe(200);
    const segunda = await exportar("b");
    expect(segunda.item).toBeUndefined();
    expect(segunda.avisos.join()).toContain("NO se exportó");
  });
});

describe("reenlazar projects/ → out/", () => {
  it("con archivos idénticos conserva todo, incluida la aprobación", async () => {
    const banco = await montar();
    const { raiz, deps, guardado, vista, eventos } = banco;
    const carpeta = await carpetaDeSalida(raiz, 9);
    await carpetaDeSalida(raiz, 5);
    await banco.aprobar(9);
    await banco.cortar();
    const antes = [await guardado(5), await guardado(9)];

    const previa = await reenlazarLista(deps, { aplicar: false });
    expect(previa.reenlazados).toEqual([banco.idDe(5), banco.idDe(9)]);
    expect([await guardado(5), await guardado(9)]).toEqual(antes);

    const resultado = await reenlazarLista(deps, { aplicar: true });

    expect(resultado).toMatchObject({ reenlazados: previa.reenlazados, problemas: [] });
    expect(await guardado(9)).toEqual({
      ...antes[1],
      version: (antes[1]?.version ?? 0) + 1,
      video: videoDe(carpeta),
      portada: portadaDe(carpeta),
    });
    expect((await vista(9)).aprobacionVigente).toBe(true);
    expect((await vista(5)).aprobacionVigente).toBe(true);
    expect(await eventos("reenlace")).toHaveLength(2);
    expect((await reenlazarLista(deps, { aplicar: true })).reenlazados).toEqual([]);
  });

  it("no reenlaza si el video o la portada no son idénticos, y lo reporta", async () => {
    const banco = await montar();
    const { raiz, deps, episodios } = banco;
    await carpetaDeSalida(raiz, 8, { video: "otros bytes" });
    await carpetaDeSalida(raiz, 9, { portada: "otra portada" });
    await banco.cortar();
    const antes = await episodios();

    const resultado = await reenlazarLista(deps, { aplicar: true });

    expect(resultado.reenlazados).toEqual([]);
    expect(resultado.problemas.map((p) => p.donde)).toEqual([banco.idDe(8), banco.idDe(9)]);
    expect(await episodios()).toEqual(antes);
  });

  it("sin portada en out/ conserva la que tiene", async () => {
    const banco = await montar();
    const { raiz, deps, guardado } = banco;
    const carpeta = await carpetaDeSalida(raiz, 9, { portada: null });
    await banco.cortar();
    const { portada } = await guardado(9);

    await reenlazarLista(deps, { aplicar: true });

    expect(await guardado(9)).toMatchObject({ video: videoDe(carpeta), portada });
  });

  it("en convivencia no toca nada y explica que primero hay que cortar", async () => {
    const { raiz, deps, episodios } = await montar();
    await carpetaDeSalida(raiz, 9);
    const antes = await episodios();

    const resultado = await reenlazarLista(deps, { aplicar: true });

    expect(resultado.reenlazados).toEqual([]);
    expect(resultado.avisos.join()).toContain("npm run corte");
    expect(await episodios()).toEqual(antes);
  });

  it("las subidas abiertas bloquean", async () => {
    const banco = await montar();
    const { raiz, deps } = banco;
    await carpetaDeSalida(raiz, 9);
    await banco.cortar();
    await banco.crearTrabajo(crearTrabajo({ episodioId: banco.idDe(9), estado: "incierto" }));

    const resultado = await reenlazarLista(deps, { aplicar: true });

    expect(resultado.reenlazados).toEqual([]);
    expect(resultado.problemas).toMatchObject([{ donde: banco.idDe(9) }]);
  });
});

describe("npm run lista", () => {
  const archivo = (relativa: string) => fileURLToPath(new URL(relativa, import.meta.url));
  const precarga = (nombre: string) => pathToFileURL(archivo(`../apoyo/${nombre}`)).href;

  const baseCortada = async (datos: string) => {
    const almacen = abrirAlmacenSqlite({ ruta: path.join(datos, "video-publisher.sqlite") });
    await cortarEn(almacen);
    await almacen.cerrar();
  };

  it("al arrancar la app los confirmados entran solos a «Por revisar»", {
    timeout: 30_000,
  }, async () => {
    const raiz = await crearRaiz({ episodios: 0 });
    const libre = net.createServer().listen(0, "127.0.0.1");
    await once(libre, "listening");
    const { port } = libre.address() as net.AddressInfo;
    libre.close();
    await carpetaDeSalida(raiz, 1);
    await baseCortada(path.join(raiz.base, "datos"));
    const hijo = spawn(
      process.execPath,
      [
        ...["guardia.ts", "cli.ts", "servidor.ts"].flatMap((f) => ["--import", precarga(f)]),
        archivo("../../src/server/main.ts"),
      ],
      {
        env: {
          ...entornoLimpio(),
          PRUEBA_RAIZ: raiz.raiz,
          PRUEBA_DATOS: path.join(raiz.base, "datos"),
          PRUEBA_PUERTO_V1: "1",
          PRUEBA_PUERTO: String(port),
        },
      },
    );
    let salida = "";
    for (const flujo of [hijo.stdout, hijo.stderr]) {
      flujo.on("data", (trozo: Buffer) => {
        salida += trozo.toString("utf8");
      });
    }
    try {
      const limite = Date.now() + 20_000;
      while (!salida.includes("Nuevos en «Por revisar»") && hijo.exitCode === null) {
        if (Date.now() > limite) break;
        await esperar(50);
      }
      expect(salida).toContain("Nuevos en «Por revisar» desde out/: ep01-animal-1.");
    } finally {
      if (hijo.exitCode === null) {
        const fin = once(hijo, "exit");
        hijo.stdin.write("\n");
        await fin;
      }
      await raiz.borrar();
    }
  });

  it("la vista previa no escribe; --aplicar crea y respalda", { timeout: 30_000 }, async () => {
    const raiz = await crearRaiz({ episodios: 0 });
    const datos = path.join(raiz.base, "datos");
    const correr = async (...argumentos: string[]) => {
      const { stdout } = await promisify(execFile)(
        process.execPath,
        [
          ...["guardia.ts", "cli.ts"].flatMap((f) => ["--import", precarga(f)]),
          archivo("../../src/server/cli/lista.ts"),
          ...argumentos,
        ],
        {
          env: {
            ...entornoLimpio(),
            PRUEBA_RAIZ: raiz.raiz,
            PRUEBA_DATOS: datos,
            PRUEBA_PUERTO_V1: "1",
          },
        },
      );
      return stdout;
    };
    try {
      await carpetaDeSalida(raiz, 1);

      // Sin base todavía (convivencia): explica y no crea nada en disco.
      expect(await correr()).toContain("npm run corte");
      await expect(readdir(datos)).rejects.toThrow();

      await baseCortada(datos);
      const previa = await correr();
      expect(previa).toContain("+ ep01-animal-1");
      expect(previa).toContain("Por revisar: 1");
      expect(previa).toContain("Devueltos: 0");
      await expect(readdir(path.join(datos, "respaldos"))).rejects.toThrow();

      expect(await correr("--aplicar")).toContain("Hecho.");
      expect(await readdir(path.join(datos, "respaldos"))).toEqual([
        expect.stringMatching(/^antes-de-sincronizar-/),
      ]);
      const despues = await correr();
      expect(despues).toContain("Entran a «Por revisar»: 0");
      expect(despues).toContain("Por revisar: 1");
    } finally {
      await raiz.borrar();
    }
  });
});
