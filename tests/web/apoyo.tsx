/** Utilidades de las pruebas de la interfaz: servidor falso (`fetch`) y montaje con rutas. */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import { RouterProvider } from "react-router";
import { onTestFinished, vi } from "vitest";
import { REDES, type Red } from "../../src/compartido/redes.ts";
import type { Episodio } from "../../src/compartido/tipos.ts";
import { calcularHuella } from "../../src/server/dominio/huella.ts";
import { calcularResumen, type Resumen } from "../../src/server/dominio/resumen.ts";
import { construirVista, type EpisodioVista } from "../../src/server/dominio/vista.ts";
import type { Trabajo } from "../../src/server/puertos/almacen.ts";
import { redirigirSiCaducaLaSesion } from "../../src/web/api/clienteConsultas.ts";
import { crearRouterEnMemoria } from "../../src/web/rutas.tsx";
import {
  AHORA,
  type CambiosEpisodio,
  conAprobacion,
  crearEpisodio,
  SHA_PORTADA,
  SHA_VIDEO,
} from "../apoyo/fabricas.ts";

export function vistaDe(
  episodio: Episodio,
  trabajos: readonly Trabajo[] = [],
  /** Redes que programa Zernio. */
  programan: readonly Red[] = [],
): EpisodioVista {
  return construirVista(episodio, {
    hashVideo: SHA_VIDEO,
    hashPortada: SHA_PORTADA,
    trabajos,
    ahora: AHORA,
    programan,
  });
}

/** Episodio en borrador, válido, listo para aprobar. */
export function borrador(cambios: CambiosEpisodio = {}): EpisodioVista {
  return vistaDe(crearEpisodio(cambios));
}

/** Episodio aprobado con la aprobación vigente (ninguna red en la plataforma). */
export function aprobado(
  cambios: CambiosEpisodio = {},
  programan: readonly Red[] = [],
): EpisodioVista {
  const base = crearEpisodio({ ...cambios, todas: { estado: "aprobado", ...cambios.todas } });
  const huella = calcularHuella(base, SHA_VIDEO, SHA_PORTADA);
  return vistaDe({ ...base, aprobacion: conAprobacion(huella) }, [], programan);
}

/** Con YouTube ya programado en la plataforma: todo el episodio queda en solo lectura. */
export function enPlataforma(red: Red = "youtube", programan: readonly Red[] = []): EpisodioVista {
  const base = crearEpisodio({
    todas: { estado: "aprobado" },
    redes: { [red]: { estado: "programado", idRemoto: "remoto-1" } },
  });
  const huella = calcularHuella(base, SHA_VIDEO, SHA_PORTADA);
  return vistaDe({ ...base, aprobacion: conAprobacion(huella) }, [], programan);
}

/** El resumen real del servidor, calculado sobre estas vistas (sin conflictos ni descartes). */
export function resumenDe(
  vistas: readonly EpisodioVista[],
  extra: { descartadas?: ReadonlySet<string>; ahora?: Date } = {},
): Resumen {
  const resumen = calcularResumen(
    {
      episodios: vistas.map((vista) => ({
        episodio: vista,
        huellaActual: vista.huellaActual,
        trabajos: vista.redes.youtube.trabajo ? [vista.redes.youtube.trabajo] : [],
        medios: vista.medios,
        versionNueva: null,
      })),
      descartadas: extra.descartadas ?? new Set(),
    },
    extra.ahora ?? AHORA,
  );
  // Los avisos de huecos son una regla aparte (probada en `alertas-reglas`); aquí solo meten ruido.
  return { ...resumen, alertas: resumen.alertas.filter((a) => a.codigo !== "hueco_calendario") };
}

export interface Llamada {
  metodo: string;
  ruta: string;
  cuerpo: unknown;
  cabeceras: Record<string, string>;
}

export interface RespuestaFalsa {
  estado?: number;
  cuerpo?: unknown;
}

type Manejador = (llamada: Llamada) => RespuestaFalsa | Promise<RespuestaFalsa>;

export interface ServidorFalso {
  llamadas: Llamada[];
  /** Cambia el episodio que devuelven las lecturas. */
  poner(episodio: EpisodioVista): void;
  /** Respuesta a una ruta (`MÉTODO /ruta`, sin consulta) en adelante. */
  responder(clave: string, manejador: Manejador): void;
  de(metodo: string, rutaIncluye: string): Llamada[];
}

export function instalarServidorFalso(
  episodios: EpisodioVista[],
  trabajos: Trabajo[] = [],
): ServidorFalso {
  const actuales = new Map(episodios.map((e) => [e.id, e]));
  const manejadores = new Map<string, Manejador>();
  const llamadas: Llamada[] = [];

  const base: Manejador = (llamada) => {
    const { metodo, ruta } = llamada;
    const limpia = ruta.split("?")[0] ?? ruta;
    if (metodo === "GET" && limpia === "/api/config") {
      return {
        cuerpo: {
          modoPublicacion: "simulador",
          modo: "independiente",
          zona: "America/Mexico_City",
        },
      };
    }
    if (metodo === "GET" && limpia === "/api/sesion")
      return { cuerpo: { requerida: false, activa: true } };
    if (metodo === "GET" && limpia === "/api/trabajos") return { cuerpo: { trabajos } };
    if (metodo === "GET" && limpia === "/api/resumen") {
      return { cuerpo: resumenDe([...actuales.values()]) };
    }
    if (metodo === "GET" && limpia === "/api/entrantes") {
      return { cuerpo: { porRevisar: [], devueltos: [] } };
    }
    if (metodo === "GET" && limpia === "/api/metricas/mejores-horas") {
      return {
        cuerpo: {
          redes: REDES.map((red) => ({
            red,
            medidas: 0,
            minimo: 10,
            estado: "insuficiente",
            propias: [],
            zernio: null,
            coinciden: false,
          })),
        },
      };
    }
    if (metodo === "GET" && limpia === "/api/metricas/externos") {
      return {
        cuerpo: {
          modo: "simulador",
          disponible: true,
          pendientes: [],
          posts: { instagram: [], tiktok: [] },
          errores: {},
        },
      };
    }
    if (metodo === "POST" && limpia === "/api/metricas/externos/sincronizar") {
      return { cuerpo: { iniciadas: ["instagram", "tiktok"], modo: "simulador", errores: {} } };
    }
    if (metodo === "POST" && limpia === "/api/metricas/externos/vincular") {
      const cuerpo = (llamada.cuerpo ?? {}) as {
        episodioId?: string;
        red?: string;
        idRemoto?: string;
      };
      return { cuerpo: { ...cuerpo, url: null, lecturas: 0 } };
    }
    if (metodo === "POST" && limpia === "/api/metricas/actualizar") {
      return { cuerpo: { lecturas: 0, modo: "simulador" } };
    }
    if (metodo === "GET" && limpia === "/api/embudo") {
      const vacia = { importado: 0, aprobado: 0, programado: 0, publicado: 0, medido: 0 };
      return {
        cuerpo: {
          embudo: {
            total: vacia,
            porRed: Object.fromEntries(REDES.map((red) => [red, vacia])),
            episodios: actuales.size,
            porRevisar: 0,
          },
          escaneo: null,
        },
      };
    }
    if (metodo === "GET" && limpia === "/api/comentarios/contadores") {
      return { cuerpo: { noLeidos: 0, sinResponder: 0 } };
    }
    if (metodo === "GET" && limpia === "/api/descubrimiento") {
      return { cuerpo: { videosNuevos: [], versionesNuevas: [], portadas: [] } };
    }
    const eliminar = /^\/api\/episodios\/([^/]+)\/eliminar$/.exec(limpia);
    if (metodo === "POST" && eliminar) {
      const id = decodeURIComponent(eliminar[1] ?? "");
      const episodio = actuales.get(id);
      actuales.delete(id);
      return { cuerpo: { id, numero: episodio?.numero ?? 0 } };
    }
    if (metodo === "GET" && limpia === "/api/episodios") {
      return { cuerpo: { episodios: [...actuales.values()] } };
    }
    const coincide = /^\/api\/episodios\/([^/]+)$/.exec(limpia);
    if (metodo === "GET" && coincide) {
      const episodio = actuales.get(decodeURIComponent(coincide[1] ?? ""));
      return episodio
        ? { cuerpo: episodio }
        : { estado: 404, cuerpo: { error: { codigo: "no_encontrado", mensaje: "No existe." } } };
    }
    return {
      estado: 500,
      cuerpo: { error: { codigo: "interno", mensaje: `Sin manejador: ${metodo} ${ruta}` } },
    };
  };

  const servidor: ServidorFalso = {
    llamadas,
    poner: (episodio) => actuales.set(episodio.id, episodio),
    responder: (clave, manejador) => manejadores.set(clave, manejador),
    de: (metodo, rutaIncluye) =>
      llamadas.filter((l) => l.metodo === metodo && l.ruta.includes(rutaIncluye)),
  };

  const falso = async (entrada: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const metodo = (init?.method ?? "GET").toUpperCase();
    const ruta =
      typeof entrada === "string"
        ? entrada
        : entrada instanceof URL
          ? entrada.pathname
          : entrada.url;
    const cabeceras = (init?.headers ?? {}) as Record<string, string>;
    const llamada: Llamada = {
      metodo,
      ruta,
      cuerpo: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
      cabeceras,
    };
    llamadas.push(llamada);
    const limpia = ruta.split("?")[0] ?? ruta;
    const manejador = manejadores.get(`${metodo} ${limpia}`) ?? base;
    const { estado = 200, cuerpo } = await manejador(llamada);
    return new Response(cuerpo === undefined ? null : JSON.stringify(cuerpo), {
      status: estado,
      headers: { "Content-Type": "application/json" },
    });
  };
  vi.stubGlobal("fetch", falso);
  return servidor;
}

export function montar(ruta: string) {
  const cliente = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity } },
  });
  const router = crearRouterEnMemoria([ruta]);
  // Igual que en main.tsx: una sesión caducada lleva a /entrar desde cualquier petición.
  onTestFinished(redirigirSiCaducaLaSesion(router));
  const resultado = render(
    <QueryClientProvider client={cliente}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return { ...resultado, cliente, router };
}
