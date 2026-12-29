/**
 * Trabajador único y en serie (plan §4.6 y D3). Al arrancar no hace red: solo da por cerrado lo
 * que quedó a medias. Trabajo, publicación y bitácora cambian siempre en la misma transacción.
 */
import { PassThrough, pipeline } from "node:stream";
import {
  aplicarResultado,
  aprobacionVigente,
  type ResultadoTrabajo,
} from "../../compartido/estados.ts";
import type { Episodio } from "../../compartido/tipos.ts";
import type { ModoPublicacion } from "../config.ts";
import type { Almacen, Trabajo, Tx } from "../puertos/almacen.ts";
import type { AlmacenMedios } from "../puertos/medios.ts";
import {
  type ContextoPublicacion,
  ErrorPublicacion,
  type Publicadores,
} from "../puertos/publicador.ts";
import type { Reloj } from "../puertos/reloj.ts";
import { ocultar } from "../seguridad/ocultar.ts";
import { sinRutas } from "../seguridad/sin-rutas.ts";
import type { CasosAlertas } from "./alertas.ts";
import type { CasosComentarios } from "./comentarios.ts";
import type { Escaner } from "./escaner.ts";
import type { ServicioHashes } from "./hashes.ts";
import type { RecolectorMetricas } from "./metricas.ts";
import { candadoV1, huellaDeDisco, revisar } from "./publicar.ts";
import type { SondeoRemoto } from "./sondeo-remoto.ts";

export const ESPERA_APAGADO_MS = 30_000;
const GRACIA_TRAS_ABORTAR_MS = 5000;
const MS_ENTRE_PROGRESOS = 1000;
const INTERRUMPIDO_ANTES = "Interrumpido antes de subir.";
const INTERRUMPIDO_DESPUES = "La subida se interrumpió.";

export interface DependenciasTrabajador {
  modo: ModoPublicacion;
  raizContenido: string;
  almacen: Almacen;
  medios: AlmacenMedios;
  hashes: ServicioHashes;
  publicadores: Publicadores;
  reloj: Reloj;
  /** Solo para `ocultar()`. */
  entorno: Record<string, string | undefined>;
  /** Cada cuánto mira la cola si nadie lo despierta. */
  pausaMs?: number;
  /** Reloj monótono para espaciar el progreso. */
  cronometro?: () => number;
  /** Consulta los posts programados en Zernio cuando no hay subidas pendientes. */
  sondeo?: SondeoRemoto;
  /** Lee las métricas de lo ya publicado, también cuando no hay subidas pendientes. */
  metricas?: RecolectorMetricas;
  /** Revisa alertas nuevas y avisa fuera de la app, también cuando no hay subidas pendientes. */
  alertas?: Pick<CasosAlertas, "revisar">;
  /** Busca episodios nuevos o cambiados en content-creator (solo lectura), una vez por minuto. */
  escaner?: Pick<Escaner, "tick">;
  /** Sondea los comentarios de lo ya publicado (cada 10 min como mínimo). */
  comentarios?: Pick<CasosComentarios, "sondear">;
  /** Fallos del propio trabajador, ya saneados. */
  avisar?: (mensaje: string) => void;
}

/** Aplica el resultado a la publicación, al trabajo y a la bitácora dentro de `tx`. */
async function cerrar(
  tx: Tx,
  trabajo: Trabajo,
  resultado: ResultadoTrabajo,
  { evento, ts }: { evento: "subida-terminada" | "subida-interrumpida"; ts: string },
): Promise<void> {
  const { episodioId, red } = trabajo;
  // Lo incierto conserva el id que se persistió en el punto sin retorno.
  const idRemoto =
    resultado.tipo === "fallido"
      ? undefined
      : (resultado.idRemoto ?? trabajo.idRemoto ?? undefined);
  const final = resultado.tipo === "incierto" ? { ...resultado, idRemoto } : resultado;
  await tx.trabajos.actualizar(trabajo.id, {
    estado: resultado.tipo,
    error: resultado.tipo === "exito" ? null : resultado.mensaje,
    terminadoEn: ts,
    ...(idRemoto === undefined ? {} : { idRemoto }),
  });
  const episodio = await tx.episodios.obtener(episodioId);
  if (episodio && episodio.redes[red].ciclo === trabajo.ciclo) {
    await tx.episodios.actualizar(aplicarResultado(episodio, red, final), episodio.version);
  }
  await tx.bitacora.agregar({
    ts,
    evento,
    origen: "v2",
    actor: "trabajador",
    episodioId,
    red,
    datos: {
      trabajo: trabajo.id,
      resultado: resultado.tipo,
      ...(resultado.tipo === "exito" ? { estado: resultado.estado } : { error: resultado.mensaje }),
    },
  });
}

export function crearTrabajador(deps: DependenciasTrabajador) {
  const { modo, almacen, medios, hashes, publicadores, reloj, entorno } = deps;
  const { pausaMs = 1000, cronometro = () => performance.now(), avisar = () => {} } = deps;
  const limpiar = (texto: string) => sinRutas(ocultar(texto, entorno));
  const ahora = () => reloj.ahora().toISOString();

  let parando = false;
  /** Corta el sondeo al apagar, para no esperar consultas pendientes. */
  const cierreSondeo = new AbortController();
  let fila: Promise<unknown> = Promise.resolve();
  let bucle: Promise<void> | null = null;
  let despertador: (() => void) | null = null;
  let control: AbortController | null = null;

  /** Sin red: pendientes y en curso quedan `fallido` o `incierto` según el punto sin retorno. */
  async function recuperar(): Promise<number> {
    return almacen.transaccion(async (tx) => {
      const aMedias = (await tx.trabajos.abiertos()).filter(
        (t) => t.estado === "pendiente" || t.estado === "en_curso",
      );
      for (const trabajo of aMedias) {
        const resultado: ResultadoTrabajo =
          trabajo.estado === "en_curso" && trabajo.puntoSinRetorno
            ? {
                tipo: "incierto",
                mensaje: INTERRUMPIDO_DESPUES,
                idRemoto: trabajo.idRemoto ?? undefined,
              }
            : { tipo: "fallido", mensaje: INTERRUMPIDO_ANTES };
        await cerrar(tx, trabajo, resultado, { evento: "subida-interrumpida", ts: ahora() });
      }
      return aMedias.length;
    });
  }

  /** Repite todas las comprobaciones antes de tocar la red. */
  async function revalidar(
    trabajo: Trabajo,
  ): Promise<{ motivo: string } | { episodio: Episodio; tamano: number }> {
    if (modo === "desactivada") return { motivo: "La publicación está desactivada." };
    const { episodio, abiertos } = await almacen.leer(async (tx) => ({
      episodio: await tx.episodios.obtener(trabajo.episodioId),
      abiertos: await tx.trabajos.abiertos(trabajo.episodioId),
    }));
    if (!episodio) return { motivo: "El episodio ya no existe." };
    const disco = await huellaDeDisco(hashes, episodio, true);
    if (
      !disco.video ||
      disco.huella !== trabajo.huella ||
      !aprobacionVigente(episodio, disco.huella)
    ) {
      return { motivo: "La aprobación ya no está vigente: cambió el contenido o el archivo." };
    }
    if (episodio.redes[trabajo.red].ciclo !== trabajo.ciclo) {
      return { motivo: "La red se restableció después de encolar." };
    }
    const rechazo = revisar(trabajo.red, {
      episodio,
      trabajos: abiertos.filter((t) => t.id !== trabajo.id),
      redes: [trabajo.red],
      inmediato: trabajo.inmediato,
      ahora: reloj.ahora(),
      publicadores,
      candado: await candadoV1(almacen, deps.raizContenido, episodio),
    });
    if (rechazo) return { motivo: rechazo.motivo };
    const info = await medios.info(episodio.video);
    return info ? { episodio, tamano: info.tamano } : { motivo: "Falta el video en el disco." };
  }

  function medioDe(ruta: string, tamano: number): ContextoPublicacion["medio"] {
    return {
      tamano,
      abrir(inicio, fin) {
        const salida = new PassThrough();
        const rango =
          inicio === undefined && fin === undefined
            ? undefined
            : { inicio: inicio ?? 0, fin: fin ?? tamano - 1 };
        medios.abrir(ruta, rango).then(
          (origen) => pipeline(origen, salida, () => {}),
          (error: Error) => salida.destroy(error),
        );
        return salida;
      },
    };
  }

  async function ejecutar(trabajo: Trabajo, senal: AbortSignal): Promise<void> {
    const terminar = (resultado: ResultadoTrabajo, enviados?: number) =>
      almacen.transaccion(async (tx) => {
        if (enviados !== undefined) {
          await tx.trabajos.actualizar(trabajo.id, { bytesEnviados: enviados });
        }
        const actual = (await tx.trabajos.porPeticion(trabajo.peticionId)).find(
          (t) => t.id === trabajo.id,
        );
        await cerrar(tx, actual ?? trabajo, resultado, {
          evento: "subida-terminada",
          ts: ahora(),
        });
      });

    let revisado: Awaited<ReturnType<typeof revalidar>>;
    try {
      revisado = await revalidar(trabajo);
    } catch (error) {
      revisado = { motivo: `No se pudo comprobar antes de subir: ${(error as Error).message}` };
    }
    if ("motivo" in revisado) {
      await terminar({ tipo: "fallido", mensaje: limpiar(revisado.motivo) });
      return;
    }
    const { episodio, tamano } = revisado;

    await almacen.transaccion(async (tx) => {
      await tx.trabajos.actualizar(trabajo.id, { bytesTotal: tamano });
      await tx.bitacora.agregar({
        ts: ahora(),
        evento: "subida-iniciada",
        origen: "v2",
        actor: "trabajador",
        episodioId: trabajo.episodioId,
        red: trabajo.red,
        datos: { trabajo: trabajo.id, bytes: tamano },
      });
    });

    let punto = false;
    let enviados = 0;
    let ultimoGuardado = Number.NEGATIVE_INFINITY;
    const contexto: ContextoPublicacion = {
      medio: medioDe(episodio.video, tamano),
      inmediato: trabajo.inmediato,
      senal,
      progreso(bytes) {
        enviados = bytes;
        const momento = cronometro();
        if (momento - ultimoGuardado < MS_ENTRE_PROGRESOS) return;
        ultimoGuardado = momento;
        almacen
          .transaccion((tx) => tx.trabajos.actualizar(trabajo.id, { bytesEnviados: bytes }))
          .catch((error: Error) => avisar(limpiar(`No se guardó el progreso: ${error.message}`)));
      },
      async puntoSinRetorno(idRemoto) {
        await almacen.transaccion((tx) =>
          tx.trabajos.actualizar(trabajo.id, {
            puntoSinRetorno: true,
            ...(idRemoto === undefined ? {} : { idRemoto }),
          }),
        );
        punto = true;
      },
    };

    let resultado: ResultadoTrabajo;
    try {
      const hecho = await publicadores[trabajo.red].publicar(episodio, contexto);
      resultado = {
        tipo: "exito",
        estado: hecho.estado,
        idRemoto: hecho.idRemoto,
        url: hecho.url === null ? null : ocultar(hecho.url, entorno),
        nota: hecho.nota === null ? null : limpiar(hecho.nota),
      };
    } catch (error) {
      const declarado = error instanceof ErrorPublicacion ? error : null;
      const mensaje = limpiar(error instanceof Error ? error.message : String(error));
      resultado =
        declarado?.tipo !== "seguro" && (punto || declarado?.tipo === "incierto")
          ? { tipo: "incierto", mensaje, idRemoto: declarado?.idRemoto }
          : { tipo: "fallido", mensaje };
    }
    await terminar(resultado, enviados);
  }

  /** Atiende el pendiente más antiguo. `false` si no había ninguno. Nunca hay dos a la vez. */
  function procesarSiguiente(): Promise<boolean> {
    const turno = fila.then(async () => {
      if (parando) return false;
      const trabajo = await almacen.transaccion((tx) => tx.trabajos.reclamarSiguiente(ahora()));
      if (!trabajo) return false;
      control = new AbortController();
      await ejecutar(trabajo, control.signal);
      return true;
    });
    fila = turno.catch(() => {});
    return turno;
  }

  function dormir(): Promise<void> {
    return new Promise((resolver) => {
      const espera = setTimeout(resolver, pausaMs);
      despertador = () => {
        clearTimeout(espera);
        resolver();
      };
    });
  }

  function iniciar(): void {
    if (bucle || parando) return;
    bucle = (async () => {
      while (!parando) {
        let atendido = false;
        try {
          atendido = await procesarSiguiente();
        } catch (error) {
          avisar(limpiar(`El trabajador falló: ${(error as Error).message}`));
        }
        if (!atendido && !parando && deps.sondeo) {
          try {
            await deps.sondeo.sondear(cierreSondeo.signal);
          } catch (error) {
            avisar(limpiar(`El sondeo falló: ${(error as Error).message}`));
          }
        }
        if (!atendido && !parando && deps.metricas) {
          try {
            await deps.metricas.recolectar(cierreSondeo.signal);
          } catch (error) {
            avisar(limpiar(`La lectura de métricas falló: ${(error as Error).message}`));
          }
        }
        if (!atendido && !parando && deps.escaner) {
          try {
            await deps.escaner.tick(cierreSondeo.signal);
          } catch (error) {
            avisar(limpiar(`El escáner falló: ${(error as Error).message}`));
          }
        }
        if (!atendido && !parando && deps.comentarios) {
          try {
            await deps.comentarios.sondear(cierreSondeo.signal);
          } catch (error) {
            avisar(limpiar(`El sondeo de comentarios falló: ${(error as Error).message}`));
          }
        }
        if (!atendido && !parando && deps.alertas) {
          try {
            await deps.alertas.revisar(cierreSondeo.signal);
          } catch (error) {
            avisar(limpiar(`La revisión de alertas falló: ${(error as Error).message}`));
          }
        }
        if (!atendido && !parando) await dormir();
      }
    })();
  }

  /** Deja de reclamar y espera al trabajo en curso; si no acaba, lo interrumpe. */
  async function detener(esperaMs: number = ESPERA_APAGADO_MS): Promise<void> {
    parando = true;
    cierreSondeo.abort();
    despertador?.();
    const enCurso = Promise.allSettled([bucle, fila]);
    const acaba = (milisegundos: number) =>
      new Promise<boolean>((resolver) => {
        const limite = setTimeout(() => resolver(false), milisegundos);
        enCurso.then(() => {
          clearTimeout(limite);
          resolver(true);
        });
      });
    if (await acaba(esperaMs)) return;
    control?.abort();
    await acaba(GRACIA_TRAS_ABORTAR_MS);
  }

  return {
    recuperar,
    procesarSiguiente,
    iniciar,
    detener,
    despertar: () => despertador?.(),
  };
}

export type Trabajador = ReturnType<typeof crearTrabajador>;
