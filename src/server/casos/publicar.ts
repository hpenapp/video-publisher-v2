/**
 * Simulación y encolado de subidas con las barreras contra el doble envío (plan §4.6).
 * `revisar` lo comparte el trabajador, que lo repite todo antes de ejecutar.
 */
import { createHash, randomUUID } from "node:crypto";
import type { CuerpoPublicar, CuerpoSimular } from "../../compartido/esquemas.ts";
import { aprobacionVigente, enPlataforma } from "../../compartido/estados.ts";
import { REDES, type Red } from "../../compartido/redes.ts";
import type { Episodio } from "../../compartido/tipos.ts";
import type { ModoPublicacion } from "../config.ts";
import { motivoDeElegibilidad } from "../dominio/elegibilidad.ts";
import { ErrorDominio } from "../dominio/errores.ts";
import { calcularHuella, jsonCanonico } from "../dominio/huella.ts";
import { type Almacen, leerModo, type Trabajo, type Tx } from "../puertos/almacen.ts";
import type { Publicadores, Simulacion } from "../puertos/publicador.ts";
import type { Reloj } from "../puertos/reloj.ts";
import { ocultar } from "../seguridad/ocultar.ts";
import { sinRutas } from "../seguridad/sin-rutas.ts";
import { noExisteEpisodio } from "./episodios.ts";
import type { ServicioHashes } from "./hashes.ts";
import { leerOrigen } from "./importar-v1.ts";

const TODOS_LOS_TRABAJOS = 10_000;
/** Los que impiden crear otro en el mismo ciclo (índice `trabajo_unico`). */
const OCUPAN = new Set(["pendiente", "en_curso", "incierto", "exito"]);

export interface Omitida {
  red: Red;
  motivo: string;
}

export interface Rechazo {
  red?: Red;
  mensaje: string;
}

export interface ResultadoSimulacion {
  publicable: boolean;
  rechazos: Rechazo[];
  omitidas: Omitida[];
  redes: Partial<Record<Red, Simulacion>>;
}

export interface DependenciasPublicar {
  modo: ModoPublicacion;
  raizContenido: string;
  almacen: Almacen;
  hashes: ServicioHashes;
  publicadores: Publicadores;
  reloj: Reloj;
  /** Solo para `ocultar()`. */
  entorno: Record<string, string | undefined>;
  /** Avisa al trabajador. */
  alEncolar?: () => void;
}

/** El trabajo tal como sale por HTTP. */
export function trabajoSaneado(
  trabajo: Trabajo,
  entorno: Record<string, string | undefined>,
): Trabajo {
  return {
    ...trabajo,
    error: trabajo.error === null ? null : sinRutas(ocultar(trabajo.error, entorno)),
  };
}

/** Huella con los archivos tal como están ahora; un archivo ilegible cuenta como ausente. */
export async function huellaDeDisco(
  hashes: ServicioHashes,
  episodio: Episodio,
  sinCache: boolean,
): Promise<{ video: boolean; huella: string }> {
  const leer = async (ruta: string | null) => {
    if (ruta === null) return null;
    try {
      return await hashes.hashArchivo(ruta, { sinCache });
    } catch {
      return null;
    }
  };
  const video = await leer(episodio.video);
  const portada = await leer(episodio.portada);
  return { video: video !== null, huella: calcularHuella(episodio, video, portada) };
}

/**
 * Candado de convivencia (D2): relee `cola.json` de v1 y devuelve por qué no se puede subir.
 * Coincide por id o por el mismo video. Si no se puede leer, también rechaza.
 */
export async function candadoV1(
  almacen: Almacen,
  raizContenido: string,
  episodio: Episodio,
): Promise<(red: Red) => string | null> {
  if ((await almacen.leer(leerModo)) === "independiente") return () => null;
  let items: Episodio[];
  try {
    const origen = await leerOrigen(raizContenido);
    items = origen.episodios.filter(
      (item) => item.id === episodio.id || item.videoSha256 === episodio.videoSha256,
    );
  } catch {
    return () => "No se pudo leer cola.json de v1: no se sube para evitar duplicados.";
  }
  return (red) =>
    items.some((item) => enPlataforma(item.redes[red]))
      ? "En la app v1 esa red ya está en la plataforma."
      : null;
}

export interface Revision {
  episodio: Episodio;
  /** Trabajos del episodio que hay que tener en cuenta. */
  trabajos: readonly Trabajo[];
  redes: readonly Red[];
  inmediato: boolean;
  ahora: Date;
  publicadores: Publicadores;
  candado: (red: Red) => string | null;
}

/** `omitida`: ya no está para subirse. `rechazo`: algo lo impide ahora. `null`: adelante. */
export function revisar(
  red: Red,
  revision: Revision,
): { clase: "omitida" | "rechazo"; motivo: string } | null {
  const { episodio } = revision;
  const publicacion = episodio.redes[red];
  const omitida = (motivo: string) => ({ clase: "omitida" as const, motivo });
  const rechazo = (motivo: string) => ({ clase: "rechazo" as const, motivo });

  if (publicacion.idRemoto !== null) return omitida("Ya hay algo de esta red en la plataforma.");
  if (publicacion.estado !== "aprobado") {
    return omitida(`La red está en «${publicacion.estado}», no en «aprobado».`);
  }
  const ocupado = revision.trabajos.some(
    (t) => t.red === red && t.ciclo === publicacion.ciclo && OCUPAN.has(t.estado),
  );
  if (ocupado) return omitida("Ya hay una subida de esta red.");

  const elegibilidad = motivoDeElegibilidad(episodio, red, {
    ...revision,
    programa: revision.publicadores[red].programa === true,
  });
  if (elegibilidad) return rechazo(elegibilidad);
  const faltan = revision.publicadores[red].faltantes();
  if (faltan.length > 0) return rechazo(`Faltan variables: ${faltan.join(", ")}`);
  const enV1 = revision.candado(red);
  return enV1 ? rechazo(enV1) : null;
}

const enOrden = (redes: readonly Red[]) => REDES.filter((red) => redes.includes(red));

const trabajosDe = async (tx: Tx, episodioId: string) =>
  (await tx.trabajos.listar(TODOS_LOS_TRABAJOS)).filter((t) => t.episodioId === episodioId);

async function exigirEpisodio(tx: Tx, id: string): Promise<Episodio> {
  const episodio = await tx.episodios.obtener(id);
  if (!episodio) throw noExisteEpisodio();
  return episodio;
}

const SIN_APROBACION = "El episodio necesita una aprobación vigente.";

export function crearCasosPublicar(deps: DependenciasPublicar) {
  const { modo, raizContenido, almacen, hashes, publicadores, reloj, entorno } = deps;

  async function simular(
    id: string,
    cuerpo: CuerpoSimular,
    actor: string,
  ): Promise<ResultadoSimulacion> {
    const redes = enOrden(cuerpo.redes);
    const inmediato = cuerpo.inmediato ?? false;
    const { episodio, trabajos } = await almacen.leer(async (tx) => ({
      episodio: await exigirEpisodio(tx, id),
      trabajos: await trabajosDe(tx, id),
    }));
    const disco = await huellaDeDisco(hashes, episodio, false);
    const vigente = disco.video && aprobacionVigente(episodio, disco.huella);
    const candado = await candadoV1(almacen, raizContenido, episodio);
    const ahora = reloj.ahora();

    const rechazos: Rechazo[] = [];
    const omitidas: Omitida[] = [];
    const simulaciones: Partial<Record<Red, Simulacion>> = {};
    if (modo === "desactivada") rechazos.push({ mensaje: "La publicación está desactivada." });
    if (!vigente) rechazos.push({ mensaje: SIN_APROBACION });

    let disponibles = 0;
    for (const red of redes) {
      const motivo = revisar(red, {
        episodio,
        trabajos,
        redes,
        inmediato,
        ahora,
        publicadores,
        candado,
      });
      if (!motivo) disponibles += 1;
      else if (motivo.clase === "omitida") omitidas.push({ red, motivo: motivo.motivo });
      else rechazos.push({ red, mensaje: motivo.motivo });

      const base = publicadores[red].simular(episodio, ahora);
      const checks = [
        { ok: disco.video, texto: "El video existe en disco." },
        { ok: vigente, texto: "La aprobación está vigente." },
        ...base.checks,
      ];
      // Lo que impide subir esta red también la deja «no lista» (sin repetir un check).
      if (motivo && !checks.some((check) => !check.ok && check.texto === motivo.motivo)) {
        checks.push({ ok: false, texto: motivo.motivo });
      }
      simulaciones[red] = { ...base, checks, listo: checks.every((check) => check.ok) };
    }

    await almacen.transaccion((tx) =>
      tx.bitacora.agregar({
        ts: reloj.ahora().toISOString(),
        evento: "simulacion",
        origen: "v2",
        actor,
        episodioId: id,
        datos: { redes, inmediato },
      }),
    );
    return {
      publicable: modo !== "desactivada" && vigente && disponibles > 0,
      rechazos,
      omitidas,
      redes: simulaciones,
    };
  }

  async function publicar(id: string, cuerpo: CuerpoPublicar, peticionId: string) {
    if (modo === "desactivada") {
      throw new ErrorDominio("publicacion_desactivada", "La publicación está desactivada.");
    }
    const redes = enOrden(cuerpo.redes);
    const { inmediato, huella } = cuerpo;
    const peticionHash = createHash("sha256")
      .update(jsonCanonico({ episodio: id, redes, inmediato, huella }))
      .digest("hex");

    /** La misma clave devuelve los mismos trabajos; con otro cuerpo, 409. */
    const repetida = async (tx: Tx) => {
      const previos = await tx.trabajos.porPeticion(peticionId);
      if (previos.length === 0) return null;
      if (previos.some((t) => t.peticionHash !== peticionHash)) {
        throw new ErrorDominio("idempotencia", "Esa Idempotency-Key ya se usó con otra petición.");
      }
      return {
        trabajos: enOrden(previos.map((t) => t.red)).flatMap((red) =>
          previos.filter((t) => t.red === red).map((t) => trabajoSaneado(t, entorno)),
        ),
        omitidas: redes
          .filter((red) => !previos.some((t) => t.red === red))
          .map((red) => ({ red, motivo: "No se encoló en la petición original." })),
      };
    };

    const antes = await almacen.leer(async (tx) => ({
      repetida: await repetida(tx),
      episodio: await exigirEpisodio(tx, id),
    }));
    if (antes.repetida) return antes.repetida;

    // Fuera de la transacción: hashes sin caché y lectura de v1.
    const disco = await huellaDeDisco(hashes, antes.episodio, true);
    const candado = await candadoV1(almacen, raizContenido, antes.episodio);

    const resultado = await almacen.transaccion(async (tx) => {
      const ya = await repetida(tx);
      if (ya) return ya;
      const episodio = await exigirEpisodio(tx, id);
      if (episodio.version !== antes.episodio.version) {
        throw new ErrorDominio("version_obsoleta", "El episodio cambió. Vuelve a intentarlo.");
      }
      if (!disco.video || !aprobacionVigente(episodio, disco.huella) || huella !== disco.huella) {
        throw new ErrorDominio("aprobacion_invalida", SIN_APROBACION);
      }
      const trabajos = await trabajosDe(tx, id);
      const ahora = reloj.ahora();
      const creados: Trabajo[] = [];
      const omitidas: Omitida[] = [];
      for (const red of redes) {
        const motivo = revisar(red, {
          episodio,
          trabajos,
          redes,
          inmediato,
          ahora,
          publicadores,
          candado,
        });
        if (motivo) {
          omitidas.push({ red, motivo: motivo.motivo });
          continue;
        }
        const publicacion = episodio.redes[red];
        const trabajo: Trabajo = {
          id: randomUUID(),
          peticionId,
          peticionHash,
          episodioId: id,
          red,
          ciclo: publicacion.ciclo,
          idempotencyKey: publicacion.idempotencyKey,
          huella,
          inmediato,
          estado: "pendiente",
          puntoSinRetorno: false,
          idRemoto: null,
          bytesEnviados: 0,
          bytesTotal: 0,
          error: null,
          // Un milisegundo de diferencia fija el orden en que se atienden.
          creadoEn: new Date(ahora.getTime() + creados.length).toISOString(),
          iniciadoEn: null,
          terminadoEn: null,
        };
        await tx.trabajos.crear(trabajo);
        creados.push(trabajo);
      }
      if (creados.length === 0) {
        throw new ErrorDominio("bloqueado", "No hay ninguna red que se pueda subir.", { omitidas });
      }
      return { trabajos: creados, omitidas };
    });
    deps.alEncolar?.();
    return resultado;
  }

  async function trabajos(soloAbiertos: boolean) {
    const lista = await almacen.leer((tx) =>
      soloAbiertos ? tx.trabajos.abiertos() : tx.trabajos.listar(100),
    );
    return { trabajos: lista.map((t) => trabajoSaneado(t, entorno)) };
  }

  return { simular, publicar, trabajos };
}

export type CasosPublicar = ReturnType<typeof crearCasosPublicar>;
