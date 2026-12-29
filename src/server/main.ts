/**
 * Arranque del servidor: candado → migrar → recuperar → escuchar → trabajador (plan §4.6).
 * `--dev` acepta el servidor de Vite; `--lan` equivale a `VP_HOST=0.0.0.0`.
 */
import {
  closeSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { abrirAlmacenSqlite } from "./almacen/sqlite.ts";
import { crearApp } from "./app.ts";
import { crearNotificadorWindows } from "./avisos/windows.ts";
import { crearCasosAlertas } from "./casos/alertas.ts";
import { crearCasosComentarios } from "./casos/comentarios.ts";
import { crearCasosEpisodios, hashesEnFila } from "./casos/episodios.ts";
import { crearEscaner } from "./casos/escaner.ts";
import { crearServicioHashes } from "./casos/hashes.ts";
import { sincronizarLista } from "./casos/lista.ts";
import { crearRecolectorMetricas } from "./casos/metricas.ts";
import { carpetasProtegidas, exigirFuera } from "./casos/rutas-protegidas.ts";
import { crearSondeoRemoto } from "./casos/sondeo-remoto.ts";
import { crearTrabajador } from "./casos/trabajador.ts";
import { cargarConfig } from "./config.ts";
import { crearMediosDisco } from "./medios/disco.ts";
import {
  crearClienteComentarios,
  crearClienteExternos,
  crearPublicadores,
} from "./publicadores/indice.ts";
import type { Almacen } from "./puertos/almacen.ts";
import { crearLectorEntorno } from "./puertos/entorno.ts";
import { relojSistema } from "./puertos/reloj.ts";
import { crearLectorWindows } from "./seguridad/entorno-windows.ts";
import { ocultar } from "./seguridad/ocultar.ts";
import { urlServidor } from "./seguridad/origen.ts";

const DIR_WEB = fileURLToPath(new URL("../../dist/web", import.meta.url));

const decir = (linea: string) => process.stdout.write(`${ocultar(linea, process.env)}\n`);

function procesoVivo(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // Sin permiso para señalarlo, pero existe.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** `false` si el archivo ya existía. */
function crearConPid(archivo: string): boolean {
  try {
    const descriptor = openSync(archivo, "wx");
    writeSync(descriptor, String(process.pid));
    closeSync(descriptor);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
}

function enUso(pid?: number): Error {
  return new Error(
    `Ya hay otra instancia usando estos datos (servidor.lock, PID ${pid || "desconocido"}). ` +
      "Si no es así, borra «servidor.lock» y «servidor.lock.reemplazo» de la carpeta de datos.",
  );
}

/**
 * Borra el candado de un proceso que ya murió. Solo borra quien tiene el turno, y vuelve a leer
 * el candado con el turno tomado: así nunca elimina el que otro arranque acaba de crear.
 */
function retirarCandadoMuerto(archivo: string): void {
  const turno = `${archivo}.reemplazo`;
  if (!crearConPid(turno)) throw enUso();
  try {
    if (!existsSync(archivo)) return;
    const pid = Number(readFileSync(archivo, "utf8").trim());
    if (!Number.isInteger(pid) || pid <= 0 || procesoVivo(pid)) throw enUso(pid);
    rmSync(archivo);
  } finally {
    rmSync(turno, { force: true });
  }
}

/** Crea el candado en exclusiva; solo reemplaza el de un proceso que ya murió. */
function tomarCandado(archivo: string): () => void {
  if (!crearConPid(archivo)) {
    retirarCandadoMuerto(archivo);
    if (!crearConPid(archivo)) throw enUso();
  }
  return () => {
    // Solo se borra el candado propio.
    try {
      if (readFileSync(archivo, "utf8") === String(process.pid)) rmSync(archivo);
    } catch {
      // Ya no estaba.
    }
  };
}

async function arrancar(): Promise<void> {
  const { values } = parseArgs({
    options: {
      dev: { type: "boolean", default: false },
      lan: { type: "boolean", default: false },
    },
  });
  const config = cargarConfig(values.lan ? { ...process.env, VP_HOST: "0.0.0.0" } : process.env);

  const dirRespaldos = path.join(config.rutaDatos, "respaldos");
  const base = path.join(config.rutaDatos, "video-publisher.sqlite");
  const candado = path.join(config.rutaDatos, "servidor.lock");
  const protegidas = carpetasProtegidas(config.raizContenido);
  for (const destino of [config.rutaDatos, dirRespaldos, base, candado]) {
    await exigirFuera(destino, protegidas);
  }

  mkdirSync(config.rutaDatos, { recursive: true });
  const soltar = tomarCandado(candado);
  process.once("exit", soltar);

  let almacen: Almacen | undefined;
  try {
    const abierto = abrirAlmacenSqlite({ ruta: base, dirRespaldos, entorno: process.env });
    almacen = abierto;
    const medios = crearMediosDisco(config.raizContenido);
    const hashes = hashesEnFila(crearServicioHashes(medios, abierto));
    // El registro de Windows solo se consulta en `real`, y solo al pulsar «Comprobar».
    const lector =
      config.publicacion === "real" && process.platform === "win32"
        ? crearLectorWindows(process.env)
        : crearLectorEntorno(process.env);
    const publicadores = crearPublicadores({
      modo: config.publicacion,
      guion: config.guionSimulador,
      lector,
      reloj: relojSistema,
    });
    const escaner = crearEscaner({
      raizContenido: config.raizContenido,
      almacen: abierto,
      medios,
      reloj: relojSistema,
      entorno: process.env,
      avisar: decir,
    });
    const comentarios = crearCasosComentarios({
      modo: config.publicacion,
      almacen: abierto,
      cliente: crearClienteComentarios({ modo: config.publicacion, lector }),
      reloj: relojSistema,
      entorno: process.env,
      avisar: decir,
    });
    const alertas = crearCasosAlertas({
      modo: config.publicacion,
      raizContenido: config.raizContenido,
      almacen: abierto,
      medios,
      episodios: crearCasosEpisodios({
        almacen: abierto,
        medios,
        hashes,
        reloj: relojSistema,
        entorno: process.env,
        publicadores,
      }),
      publicadores,
      reloj: relojSistema,
      entorno: process.env,
      diasListoSinProgramar: config.diasListoSinProgramar,
      horasComentario: config.horasComentario,
      avisar: decir,
      // Opt-in, y solo donde existe PowerShell de Windows.
      ...(config.avisosWindows && process.platform === "win32"
        ? { notificador: crearNotificadorWindows({ entorno: process.env }) }
        : {}),
    });
    // Una sola instancia: el barrido del trabajador y «Actualizar métricas» no se solapan.
    const recolectorMetricas = crearRecolectorMetricas({
      modo: config.publicacion,
      almacen: abierto,
      publicadores,
      reloj: relojSistema,
      entorno: process.env,
      avisar: decir,
    });
    const trabajador = crearTrabajador({
      modo: config.publicacion,
      raizContenido: config.raizContenido,
      almacen: abierto,
      medios,
      hashes,
      publicadores,
      reloj: relojSistema,
      entorno: process.env,
      sondeo: crearSondeoRemoto({
        almacen: abierto,
        publicadores,
        reloj: relojSistema,
        entorno: process.env,
        avisar: decir,
      }),
      metricas: recolectorMetricas,
      alertas,
      comentarios,
      escaner,
      avisar: decir,
    });
    const app = crearApp({
      config,
      alertas,
      comentarios,
      escaner,
      recolectorMetricas,
      externos: crearClienteExternos({ modo: config.publicacion, lector }),
      almacen: abierto,
      medios,
      hashes,
      publicadores,
      lectorEntorno: lector,
      alEncolar: trabajador.despertar,
      reloj: relojSistema,
      entorno: process.env,
      dev: values.dev,
      dirWeb: DIR_WEB,
      registro: process.stdout,
    });

    let apagando = false;
    let sincronizacion = Promise.resolve();
    const apagar = async () => {
      if (apagando) return;
      apagando = true;
      decir("Apagando…");
      // Deja de reclamar ya; espera hasta 30 s al trabajo en curso.
      const detenido = trabajador.detener();
      await app.close();
      await detenido;
      await sincronizacion;
      await abierto.cerrar();
      soltar();
      process.exit(0);
    };
    process.on("SIGINT", apagar);
    process.on("SIGTERM", apagar);

    const interrumpidos = await trabajador.recuperar();
    if (interrumpidos > 0) decir(`Subidas interrumpidas por revisar: ${interrumpidos}.`);
    await app.listen({ host: config.host, port: config.puerto });
    trabajador.iniciar();
    decir(`Servidor listo en ${urlServidor(config.host, config.puerto)}`);
    // Después de escuchar: leer videos del HDD no debe retrasar el arranque, y un fallo no lo tumba.
    sincronizacion = sincronizarLista(
      {
        almacen: abierto,
        medios,
        hash: (ruta) => hashes.hashArchivo(ruta),
        reloj: relojSistema,
      },
      { aplicar: true },
    ).then(
      ({ nuevos, errores, avisos }) => {
        if (nuevos.length > 0) decir(`Nuevos en «Por revisar» desde out/: ${nuevos.join(", ")}.`);
        for (const { donde, motivo } of errores) decir(`out/ ${donde}: ${motivo}`);
        for (const aviso of avisos) decir(aviso);
      },
      (error: Error) => {
        decir(`No se pudo sincronizar con out/: ${error.message}`);
      },
    );
  } catch (error) {
    await almacen?.cerrar();
    if ((error as NodeJS.ErrnoException).code === "EADDRINUSE") {
      throw new Error(
        `El puerto ${config.puerto} está ocupado. Cierra el otro programa o cambia VP_PUERTO.`,
      );
    }
    throw error;
  }
}

try {
  await arrancar();
} catch (error) {
  const mensaje = error instanceof Error ? error.message : String(error);
  process.stderr.write(`${ocultar(`Error: ${mensaje}`, process.env)}\n`);
  process.exit(1);
}
