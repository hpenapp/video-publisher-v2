/** Aplicación completa sobre una raíz temporal y una base en memoria; sin escuchar. */
import type { FastifyInstance, LightMyRequestResponse } from "fastify";
import { afterEach } from "vitest";
import type { Episodio } from "../../src/compartido/tipos.ts";
import { abrirAlmacenSqlite, EN_MEMORIA } from "../../src/server/almacen/sqlite.ts";
import { crearApp, type DependenciasApp } from "../../src/server/app.ts";
import type { CasosComentarios } from "../../src/server/casos/comentarios.ts";
import { hashesEnFila } from "../../src/server/casos/episodios.ts";
import { crearServicioHashes } from "../../src/server/casos/hashes.ts";
import { aplicar, leerOrigen, planear } from "../../src/server/casos/importar-v1.ts";
import { crearTrabajador, type DependenciasTrabajador } from "../../src/server/casos/trabajador.ts";
import { cargarConfig } from "../../src/server/config.ts";
import type { EpisodioVista } from "../../src/server/dominio/vista.ts";
import { crearMediosDisco } from "../../src/server/medios/disco.ts";
import {
  crearPublicadores,
  type OpcionesPublicadores,
} from "../../src/server/publicadores/indice.ts";
import type { Almacen, Trabajo } from "../../src/server/puertos/almacen.ts";
import { crearLectorEntorno, type LectorEntorno } from "../../src/server/puertos/entorno.ts";
import type { AlmacenMedios } from "../../src/server/puertos/medios.ts";
import type { Publicadores } from "../../src/server/puertos/publicador.ts";
import { AHORA } from "./fabricas.ts";
import { crearRaiz, type Raiz } from "./raiz.ts";

export const HOST = "127.0.0.1:8790";
export const ORIGEN = `http://${HOST}`;

export interface OpcionesApp {
  episodios?: number;
  /** Importa la cola sintética antes de empezar. */
  importar?: boolean;
  /** Variables propias adicionales. */
  env?: Record<string, string>;
  /** Para forzar fallos. */
  envolver?: (almacen: Almacen) => Almacen;
  envolverMedios?: (medios: AlmacenMedios) => AlmacenMedios;
  dev?: boolean;
  dirWeb?: (raiz: Raiz) => Promise<string>;
  /** Variables falsas de las plataformas y otras opciones de los publicadores. */
  publicadores?: Partial<OpcionesPublicadores> | Publicadores;
  lector?: (env: Record<string, string>) => LectorEntorno;
  trabajador?: Partial<DependenciasTrabajador>;
  /** Bandeja de comentarios con un cliente falso; sin esto no hay camino a la red. */
  crearComentarios?: (almacen: Almacen, reloj: { ahora(): Date }) => CasosComentarios;
}

type Metodo = "GET" | "HEAD" | "POST" | "PUT" | "DELETE";

export interface Peticion {
  cuerpo?: unknown;
  /** `undefined` quita la cabecera. */
  cabeceras?: Record<string, string | undefined>;
}

const abiertas: {
  app: FastifyInstance;
  almacen: Almacen;
  raiz: Raiz;
  detener: () => Promise<void>;
}[] = [];

afterEach(async () => {
  for (const { app, almacen, raiz, detener } of abiertas.splice(0)) {
    await detener();
    await app.close();
    await almacen.cerrar();
    await raiz.borrar();
  }
});

export async function crearAppPrueba(opciones: OpcionesApp = {}) {
  const raiz = await crearRaiz({ episodios: opciones.episodios ?? 10 });
  let ahora = AHORA;
  const reloj = { ahora: () => ahora };
  const env = {
    CONTENT_CREATOR_ROOT: raiz.raiz,
    VP_DATOS: `${raiz.base}/datos`,
    ...opciones.env,
  };
  const almacen = abrirAlmacenSqlite({ ruta: EN_MEMORIA, reloj, entorno: env });
  if (opciones.importar ?? true) {
    const origen = await leerOrigen(raiz.raiz);
    await aplicar(await almacen.leer((tx) => planear(origen, tx)), almacen, reloj);
  }

  const log: string[] = [];
  const medios = crearMediosDisco(raiz.raiz);
  const config = cargarConfig(env);
  const almacenApp = opciones.envolver?.(almacen) ?? almacen;
  const mediosApp = opciones.envolverMedios?.(medios) ?? medios;
  const lectorEntorno = opciones.lector?.(env) ?? crearLectorEntorno(env);
  const publicadores =
    opciones.publicadores && "youtube" in opciones.publicadores
      ? opciones.publicadores
      : crearPublicadores({
          modo: config.publicacion,
          guion: config.guionSimulador,
          lector: lectorEntorno,
          reloj,
          pausaSimuladorMs: 1,
          ...opciones.publicadores,
        });
  const hashes = hashesEnFila(crearServicioHashes(mediosApp, almacenApp));
  // Sin `iniciar()`: cada prueba decide cuándo se atiende la cola.
  const trabajador = crearTrabajador({
    modo: config.publicacion,
    raizContenido: config.raizContenido,
    almacen: almacenApp,
    medios: mediosApp,
    hashes,
    publicadores,
    reloj,
    entorno: env,
    ...opciones.trabajador,
  });
  const deps: DependenciasApp = {
    config,
    almacen: almacenApp,
    medios: mediosApp,
    reloj,
    entorno: env,
    publicadores,
    lectorEntorno,
    hashes,
    ...(opciones.crearComentarios
      ? { comentarios: opciones.crearComentarios(almacenApp, reloj) }
      : {}),
    registro: { write: (linea) => log.push(linea) },
    ...(opciones.dev === undefined ? {} : { dev: opciones.dev }),
    ...(opciones.dirWeb ? { dirWeb: await opciones.dirWeb(raiz) } : {}),
  };
  const app = crearApp(deps);
  abiertas.push({ app, almacen, raiz, detener: () => trabajador.detener(0) });

  async function pedir(
    metodo: Metodo,
    url: string,
    { cuerpo, cabeceras = {} }: Peticion = {},
  ): Promise<LightMyRequestResponse> {
    const mutacion = metodo === "POST" || metodo === "PUT" || metodo === "DELETE";
    const conCuerpo = metodo === "POST" || metodo === "PUT";
    const todas: Record<string, string | undefined> = {
      host: HOST,
      ...(mutacion ? { origin: ORIGEN } : {}),
      ...(conCuerpo ? { "content-type": "application/json" } : {}),
      ...cabeceras,
    };
    const headers = Object.fromEntries(
      Object.entries(todas).filter((par): par is [string, string] => par[1] !== undefined),
    );
    return app.inject({
      method: metodo,
      url,
      headers,
      ...(cuerpo === undefined
        ? {}
        : { payload: typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo) }),
    });
  }

  const idDe = (n: number) => `ep${String(n).padStart(2, "0")}-animal-${n}`;
  const guardado = async (n: number) =>
    (await almacen.leer((tx) => tx.episodios.obtener(idDe(n)))) as Episodio;
  const vista = async (n: number) =>
    (await pedir("GET", `/api/episodios/${idDe(n)}`)).json<EpisodioVista>();
  const aprobar = async (n: number) => {
    const { version, huellaActual } = await vista(n);
    return pedir("POST", `/api/episodios/${idDe(n)}/aprobar`, {
      cuerpo: { version, huella: huellaActual, textoDelSi: "sí" },
    });
  };
  const eventos = async (evento?: string) =>
    (await almacen.leer((tx) => tx.bitacora.listar({ evento, limite: 500 }))).eventos;
  const crearTrabajo = (trabajo: Trabajo) =>
    almacen.transaccion((tx) => tx.trabajos.crear(trabajo));

  return {
    app,
    almacen,
    raiz,
    log,
    pedir,
    idDe,
    guardado,
    vista,
    aprobar,
    eventos,
    crearTrabajo,
    trabajador,
    avanzar: (milisegundos: number) => {
      ahora = new Date(ahora.getTime() + milisegundos);
    },
  };
}

export const codigoDe = (respuesta: LightMyRequestResponse) =>
  respuesta.json<{ error: { codigo: string } }>().error.codigo;
