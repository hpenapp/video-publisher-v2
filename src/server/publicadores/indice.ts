/**
 * Crea los publicadores según `VP_PUBLICACION` (plan D1 y F4). Solo en `real` existe un camino
 * hacia la red; `simulador` y `desactivada` conservan la simulación (dry-run).
 */
import type { PostExterno, RedExterna } from "../../compartido/externos.ts";
import { REDES, type Red } from "../../compartido/redes.ts";
import type { ModoPublicacion } from "../config.ts";
import type { ClienteComentarios } from "../puertos/comentarios.ts";
import { faltantesDe, type LectorEntorno, usaZernio } from "../puertos/entorno.ts";
import type { ClienteExternos } from "../puertos/externos.ts";
import {
  type Comprobacion,
  ErrorPublicacion,
  type Publicador,
  type Publicadores,
} from "../puertos/publicador.ts";
import type { Reloj } from "../puertos/reloj.ts";
import { CREDENCIALES_PRESENTES, type DependenciasAdaptador } from "./comun.ts";
import { crearFacebook, simularFacebook } from "./facebook.ts";
import { crearMetricasFacebook } from "./facebook-metricas.ts";
import { crearClienteHttp, DESTINOS, type Destinos, type Tiempos } from "./http.ts";
import { crearInstagram, type Sondeo, simularInstagram } from "./instagram.ts";
import { versionVisible } from "./meta.ts";
import { crearSimulado, type GuionSimulado } from "./simulado.ts";
import { crearTiktok, simularTiktok, type Troceo } from "./tiktok.ts";
import { crearYoutube, simularYoutube } from "./youtube.ts";
import { crearMetricasYoutube } from "./youtube-metricas.ts";
import { crearZernio, REDES_ZERNIO, type RedZernio, simularZernio } from "./zernio.ts";
import { crearComentariosZernio } from "./zernio-comentarios.ts";
import { crearExternosZernio } from "./zernio-externos.ts";
import { crearMetricasZernio } from "./zernio-metricas.ts";

export const CACHE_COMPROBACION_MS = 60_000;

export interface OpcionesPublicadores {
  modo: ModoPublicacion;
  guion?: Partial<Record<Red, GuionSimulado | undefined>> | null;
  lector: LectorEntorno;
  reloj: Reloj;
  /** Para las pruebas. */
  destinos?: Destinos;
  tiempos?: Tiempos;
  sondeo?: Sondeo;
  troceo?: Troceo;
  pausaSimuladorMs?: number;
}

const esRedZernio = (red: Red): red is RedZernio => REDES_ZERNIO.includes(red as RedZernio);

function simulador(red: Red, lector: LectorEntorno, faltan: () => string[]): Publicador["simular"] {
  return (episodio, ahora) => {
    if (esRedZernio(red) && usaZernio(lector)) {
      return simularZernio(episodio, red, ahora, faltan());
    }
    if (red === "youtube") return simularYoutube(episodio, ahora, faltan());
    if (red === "tiktok") return simularTiktok(episodio, ahora, faltan());
    const simular = red === "facebook" ? simularFacebook : simularInstagram;
    return simular(episodio, ahora, faltan(), versionVisible(lector));
  };
}

/** El simulador no mira las credenciales: lo dice en vez de darlas por presentes. */
function sinComprobarCredenciales(simular: Publicador["simular"]): Publicador["simular"] {
  return (episodio, ahora) => {
    const resultado = simular(episodio, ahora);
    const checks = resultado.checks.map((check) =>
      check.texto === CREDENCIALES_PRESENTES
        ? { ok: true, neutro: true, texto: "Credenciales: no se comprueban en simulador." }
        : check,
    );
    return { ...resultado, checks };
  };
}

function soloSimulacion(red: Red, lector: LectorEntorno): Publicador {
  const faltantes = () => faltantesDe(red, lector);
  return {
    red,
    ...(esRedZernio(red) && usaZernio(lector) ? { programa: true } : {}),
    faltantes,
    simular: simulador(red, lector, faltantes),
    publicar: async () => {
      throw new ErrorPublicacion("seguro", "La publicación está desactivada.");
    },
    comprobar: async () => null,
  };
}

/** La comprobación manual se recuerda un minuto. */
function conCache(publicador: Publicador, reloj: Reloj): Publicador {
  let guardada: { hasta: number; valor: Promise<Comprobacion | null> } | null = null;
  return {
    ...publicador,
    comprobar() {
      const ahora = reloj.ahora().getTime();
      if (!guardada || ahora >= guardada.hasta) {
        guardada = { hasta: ahora + CACHE_COMPROBACION_MS, valor: publicador.comprobar() };
      }
      return guardada.valor;
    },
  };
}

export function crearPublicadores(opciones: OpcionesPublicadores): Publicadores {
  const { modo, lector, reloj } = opciones;
  const porRed = (crear: (red: Red) => Publicador) =>
    Object.fromEntries(REDES.map((red) => [red, crear(red)])) as Publicadores;

  if (modo === "simulador") {
    return porRed((red) =>
      crearSimulado(
        red,
        sinComprobarCredenciales(simulador(red, lector, () => [])),
        opciones.guion?.[red],
        opciones.pausaSimuladorMs,
        esRedZernio(red) && usaZernio(lector),
      ),
    );
  }
  if (modo === "desactivada") return porRed((red) => soloSimulacion(red, lector));

  const destinos = opciones.destinos ?? DESTINOS;
  const deps: DependenciasAdaptador = {
    lector,
    destinos,
    cliente: crearClienteHttp(destinos.origenesDePrueba, opciones.tiempos),
  };
  const reales: Publicadores = {
    youtube: { ...crearYoutube(deps), ...crearMetricasYoutube(deps) },
    tiktok: crearTiktok(deps, opciones.troceo),
    instagram: crearInstagram(deps, opciones.sondeo),
    facebook: { ...crearFacebook(deps), ...crearMetricasFacebook(deps) },
  };
  // Con `ZERNIO_API_KEY`, Instagram y TikTok pasan por Zernio; sin ella, los adaptadores directos.
  if (usaZernio(lector)) {
    for (const red of REDES_ZERNIO) {
      reales[red] = { ...crearZernio(red, deps), ...crearMetricasZernio(red, deps) };
    }
  }
  return porRed((red) => conCache(reales[red], reloj));
}

/**
 * Cliente de comentarios (Zernio). Solo existe en modo `real`: en `simulador` y `desactivada` no hay
 * camino a la red, así que la bandeja queda vacía y no se puede responder.
 */
export function crearClienteComentarios(
  opciones: Pick<OpcionesPublicadores, "modo" | "lector" | "destinos" | "tiempos">,
): ClienteComentarios | null {
  if (opciones.modo !== "real") return null;
  const destinos = opciones.destinos ?? DESTINOS;
  return crearComentariosZernio({
    lector: opciones.lector,
    destinos,
    cliente: crearClienteHttp(destinos.origenesDePrueba, opciones.tiempos),
  });
}

/** Posts de ejemplo del simulador: ids estables y sin red. */
function postsSinteticos(red: RedExterna): PostExterno[] {
  const base =
    red === "instagram" ? "https://www.instagram.com/reel" : "https://www.tiktok.com/@sim/video";
  return [1, 2, 3].map((n) => ({
    id: `sim-ext-${red}-${n}`,
    red,
    platformPostId: `sim-${red}-${n}`,
    url: `${base}/${red === "instagram" ? `SIM${n}` : `700000000000000000${n}`}`,
    texto: `Publicación externa de ejemplo ${n} en ${red}`,
    publicadoEn: `2030-01-0${n}T15:00:00.000Z`,
  }));
}

/**
 * Cliente de publicaciones externas. `real` lee de Zernio; `simulador` responde en memoria, sin red;
 * `desactivada` no tiene camino a nada.
 */
export function crearClienteExternos(
  opciones: Pick<OpcionesPublicadores, "modo" | "lector" | "destinos" | "tiempos">,
): ClienteExternos | null {
  if (opciones.modo === "desactivada") return null;
  if (opciones.modo === "simulador") {
    return {
      disponible: () => true,
      listar: async (red) => postsSinteticos(red),
      sincronizar: async () => true,
    };
  }
  const destinos = opciones.destinos ?? DESTINOS;
  return crearExternosZernio({
    lector: opciones.lector,
    destinos,
    cliente: crearClienteHttp(destinos.origenesDePrueba, opciones.tiempos),
  });
}
