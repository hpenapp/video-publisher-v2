/** Ensambla la API sobre sus puertos, sin escuchar (para `app.inject()`). */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import fastifyStatic from "@fastify/static";
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from "fastify";
import { type CasosAlertas, crearCasosAlertas } from "./casos/alertas.ts";
import { type CasosComentarios, crearCasosComentarios } from "./casos/comentarios.ts";
import { crearCasosConexiones } from "./casos/conexiones.ts";
import { crearCasosEntrantes } from "./casos/entrantes.ts";
import { crearCasosEpisodios, hashesEnFila } from "./casos/episodios.ts";
import { crearEscaner, type Escaner } from "./casos/escaner.ts";
import { crearCasosExternos } from "./casos/externos.ts";
import { crearServicioHashes, type ServicioHashes } from "./casos/hashes.ts";
import {
  crearCasosMetricas,
  crearRecolectorMetricas,
  type RecolectorMetricas,
} from "./casos/metricas.ts";
import { crearCasosPublicar } from "./casos/publicar.ts";
import { crearCasosReprogramar } from "./casos/reprogramar.ts";
import type { Config } from "./config.ts";
import { ErrorDominio, ESTADO_HTTP } from "./dominio/errores.ts";
import { rutasComentarios } from "./http/rutas-comentarios.ts";
import { rutasConexiones } from "./http/rutas-conexiones.ts";
import { rutasEmbudo } from "./http/rutas-embudo.ts";
import { rutasEntrantes } from "./http/rutas-entrantes.ts";
import { rutasEpisodios } from "./http/rutas-episodios.ts";
import { rutasImportacion } from "./http/rutas-importacion.ts";
import { rutasLista } from "./http/rutas-lista.ts";
import { rutasMedios } from "./http/rutas-medios.ts";
import { rutasMetricas } from "./http/rutas-metricas.ts";
import { rutasPublicacion } from "./http/rutas-publicacion.ts";
import { rutasResumen } from "./http/rutas-resumen.ts";
import { rutasSesion } from "./http/rutas-sesion.ts";
import { crearClienteExternos } from "./publicadores/indice.ts";
import type { Almacen } from "./puertos/almacen.ts";
import type { LectorEntorno } from "./puertos/entorno.ts";
import type { ClienteExternos } from "./puertos/externos.ts";
import type { AlmacenMedios } from "./puertos/medios.ts";
import type { Publicadores } from "./puertos/publicador.ts";
import type { Reloj } from "./puertos/reloj.ts";
import { ocultar, ocultarDatos } from "./seguridad/ocultar.ts";
import { crearControlOrigen } from "./seguridad/origen.ts";
import { crearSesiones } from "./seguridad/sesiones.ts";
import { sinRutas, sinRutasEnDatos } from "./seguridad/sin-rutas.ts";

export const LIMITE_CUERPO = 256 * 1024;

const RAIZ_REPO = new URL("../../", import.meta.url);
/** Como aparece el repositorio en las pilas de error. */
const PREFIJOS_REPO = [RAIZ_REPO.href, fileURLToPath(RAIZ_REPO)];

const CSP = {
  "default-src": ["'self'"],
  "script-src": ["'self'"],
  "style-src": ["'self'", "'unsafe-inline'"],
  "img-src": ["'self'", "data:", "blob:"],
  "media-src": ["'self'", "blob:"],
  "connect-src": ["'self'"],
  "font-src": ["'self'"],
  "object-src": ["'none'"],
  "base-uri": ["'none'"],
  "form-action": ["'self'"],
  "frame-ancestors": ["'none'"],
};

const PUBLICAS = new Set(["/api/salud", "/api/sesion"]);

export interface DependenciasApp {
  config: Config;
  almacen: Almacen;
  medios: AlmacenMedios;
  reloj: Reloj;
  /** Solo para `ocultar()`. */
  entorno: Record<string, string | undefined>;
  publicadores: Publicadores;
  lectorEntorno: LectorEntorno;
  /** El mismo del trabajador, para no leer dos videos a la vez. */
  hashes?: ServicioHashes;
  /** Publicaciones externas de IG y TikTok; si falta, se crea según el modo (simulador: en memoria). */
  externos?: ClienteExternos | null;
  /** El mismo de `main.ts`, para compartir lo ya comprobado; si falta, se crea uno sin avisos. */
  alertas?: CasosAlertas;
  /** La bandeja de comentarios; si falta, se crea una sin camino a la red. */
  comentarios?: CasosComentarios;
  /** El mismo de `main.ts`; si falta, se crea uno (solo lee `content-creator`). */
  escaner?: Escaner;
  /** El mismo del trabajador, para no solapar lecturas; si falta, se crea uno. */
  recolectorMetricas?: RecolectorMetricas;
  /** Avisa al trabajador de que hay algo en la cola. */
  alEncolar?: () => void;
  /** Acepta además el servidor de Vite. */
  dev?: boolean;
  /** Interfaz compilada; se sirve si existe. */
  dirWeb?: string;
  /** Destino del log; sin él no se registra nada. */
  registro?: { write(linea: string): unknown };
}

const cuerpoError = (codigo: string, mensaje: string, detalles?: unknown) => ({
  error: { codigo, mensaje, ...(detalles === undefined ? {} : { detalles }) },
});

/** Errores de Fastify y sus plugins: nunca se reenvía su mensaje. */
const ERRORES_HTTP: Record<number, [codigo: string, mensaje: string]> = {
  403: ["ruta_prohibida", "Esa ruta no está permitida."],
  404: ["no_encontrado", "No existe."],
  413: ["cuerpo_demasiado_grande", "La petición es demasiado grande."],
  415: ["tipo_no_soportado", "Se espera application/json."],
  429: ["demasiados_intentos", "Demasiados intentos. Espera un minuto."],
};

/** Ruta pedida, ya descodificada y sin la consulta. */
function rutaPedida(req: FastifyRequest): string {
  const cruda = req.url.split("?")[0] ?? "";
  try {
    return decodeURIComponent(cruda);
  } catch {
    return cruda;
  }
}

const esDeApi = (ruta: string) => /^\/(api|media)(\/|$)/i.test(ruta);

export function crearApp(deps: DependenciasApp): FastifyInstance {
  const { config, almacen, medios, reloj, entorno, registro, dirWeb } = deps;
  const limpiar = (texto: string) => sinRutas(ocultar(texto, entorno));
  // En el log, las pilas quedan relativas al repositorio.
  const limpiarPila = (pila: string) =>
    limpiar(PREFIJOS_REPO.reduce((texto, prefijo) => texto.replaceAll(prefijo, ""), pila));

  const app: FastifyInstance = Fastify({
    bodyLimit: LIMITE_CUERPO,
    forceCloseConnections: true,
    logger: registro
      ? {
          stream: { write: (linea: string) => void registro.write(ocultar(linea, entorno)) },
          // Ni cuerpos, ni cabeceras, ni cookies, ni la consulta de la URL.
          serializers: {
            req: (req) => ({ method: req.method, url: req.url?.split("?")[0] }),
            res: (res) => ({ statusCode: res.statusCode }),
            err: (error: Error) => ({
              type: error.name,
              message: limpiar(error.message),
              stack: limpiarPila(error.stack ?? ""),
            }),
          },
        }
      : false,
    frameworkErrors: (_error, _req, reply) => {
      (reply as FastifyReply)
        .code(400)
        .send(cuerpoError("datos_invalidos", "La petición no es válida."));
    },
  });
  app.removeContentTypeParser("text/plain");
  app.decorateRequest("usuario", "");

  app.setErrorHandler((error: Error & { statusCode?: number }, req, reply) => {
    if (error instanceof ErrorDominio && error.codigo !== "interno") {
      const detalles =
        error.detalles === undefined
          ? undefined
          : sinRutasEnDatos(ocultarDatos(error.detalles, entorno));
      return reply
        .code(ESTADO_HTTP[error.codigo])
        .send(cuerpoError(error.codigo, limpiar(error.message), detalles));
    }
    const estado = error.statusCode ?? 500;
    if (estado >= 400 && estado < 500) {
      const [codigo, mensaje] = ERRORES_HTTP[estado] ?? [
        "datos_invalidos",
        "La petición no es válida.",
      ];
      return reply.code(estado).send(cuerpoError(codigo, mensaje));
    }
    req.log.error({ err: error }, "Error interno");
    return reply.code(500).send(cuerpoError("interno", "Ocurrió un error interno."));
  });

  const sesiones = crearSesiones({ clave: config.claveAcceso, almacen, reloj });
  const revisarOrigen = crearControlOrigen({ ...config, dev: deps.dev });
  const web = dirWeb && existsSync(path.join(dirWeb, "index.html")) ? dirWeb : null;

  app.register(cookie);
  app.register(helmet, {
    contentSecurityPolicy: { useDefaults: false, directives: CSP },
    referrerPolicy: { policy: "no-referrer" },
    xFrameOptions: { action: "deny" },
    // Rompen o ensucian la consola en HTTP de LAN.
    hsts: false,
    crossOriginOpenerPolicy: false,
    originAgentCluster: false,
  });
  app.register(rateLimit, { global: false });
  if (web) app.register(fastifyStatic, { root: web });

  // `after`: estos controles van detrás de los de los plugins (cabeceras y cookies).
  app.after(() => {
    app.addHook("onRequest", async (req, reply) => {
      const rechazo = revisarOrigen(req);
      if (rechazo) {
        return reply.code(rechazo.estado).send(cuerpoError(rechazo.codigo, rechazo.mensaje));
      }
      // El patrón de la ruta, no solo la URL: «/%61pi/…» también llega a la API.
      const patron = req.routeOptions.url;
      if (patron !== undefined && PUBLICAS.has(patron)) return;
      if (!esDeApi(patron ?? "") && !esDeApi(rutaPedida(req))) return;
      const identidad = await sesiones.identificar(req);
      if (!identidad) throw new ErrorDominio("sin_sesion", "Hace falta iniciar sesión.");
      req.usuario = identidad.usuario;
    });

    app.setNotFoundHandler((req, reply) => {
      const ruta = rutaPedida(req);
      const esPagina =
        (req.method === "GET" || req.method === "HEAD") &&
        !esDeApi(ruta) &&
        !ruta.split(/[/]/).includes("..") &&
        path.extname(ruta) === "";
      if (web && esPagina) return reply.sendFile("index.html");
      return reply.code(404).send(cuerpoError("no_encontrado", "No existe."));
    });
  });

  app.register(async (rutas) => {
    const hashes = deps.hashes ?? hashesEnFila(crearServicioHashes(medios, almacen));
    const { publicadores } = deps;
    const modo = config.publicacion;
    const episodios = crearCasosEpisodios({
      almacen,
      medios,
      hashes,
      reloj,
      entorno,
      publicadores: deps.publicadores,
    });
    rutasSesion(rutas, sesiones);
    rutasEpisodios(rutas, episodios, crearCasosReprogramar({ almacen, reloj }));
    const alertas =
      deps.alertas ??
      crearCasosAlertas({
        modo,
        raizContenido: config.raizContenido,
        almacen,
        medios,
        episodios,
        publicadores,
        reloj,
        entorno,
        diasListoSinProgramar: config.diasListoSinProgramar,
        horasComentario: config.horasComentario,
      });
    rutasResumen(rutas, { config, almacen, medios, alertas, reloj });
    rutasEmbudo(rutas, {
      almacen,
      escaner:
        deps.escaner ??
        crearEscaner({
          raizContenido: config.raizContenido,
          almacen,
          medios,
          reloj,
          entorno,
        }),
    });
    rutasImportacion(rutas, { raizContenido: config.raizContenido, almacen, reloj });
    const hash = (ruta: string) => hashes.hashArchivo(ruta);
    const entrantes = crearCasosEntrantes({
      almacen,
      medios,
      hash,
      reloj,
      alFallar: (error) => app.log.error({ err: error }, "Error al aceptar un entrante"),
    });
    rutasMedios(rutas, { almacen, medios, entrantes });
    rutasLista(rutas, { almacen, medios, hash, reloj });
    rutasEntrantes(rutas, entrantes);
    rutasComentarios(
      rutas,
      deps.comentarios ?? crearCasosComentarios({ modo, almacen, cliente: null, reloj, entorno }),
    );
    const casosMetricas = crearCasosMetricas({
      modo,
      almacen,
      publicadores,
      reloj,
      recolector:
        deps.recolectorMetricas ??
        crearRecolectorMetricas({ modo, almacen, publicadores, reloj, entorno }),
    });
    rutasMetricas(
      rutas,
      casosMetricas,
      crearCasosExternos({
        modo,
        almacen,
        cliente:
          deps.externos !== undefined
            ? deps.externos
            : crearClienteExternos({ modo, lector: deps.lectorEntorno }),
        metricas: casosMetricas,
        reloj,
        entorno,
      }),
    );
    rutasPublicacion(
      rutas,
      crearCasosPublicar({
        modo,
        raizContenido: config.raizContenido,
        almacen,
        hashes,
        publicadores,
        reloj,
        entorno,
        ...(deps.alEncolar ? { alEncolar: deps.alEncolar } : {}),
      }),
    );
    rutasConexiones(
      rutas,
      crearCasosConexiones({ modo, lector: deps.lectorEntorno, publicadores, entorno }),
    );
    // Lo desconocido bajo `/api` y `/media` nunca llega a los archivos estáticos.
    for (const url of ["/api/*", "/media/*"]) {
      rutas.all(url, (_req, reply) => reply.callNotFound());
    }
  });

  return app;
}
