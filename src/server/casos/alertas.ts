/**
 * Resumen con todas las alertas y aviso de Windows de las críticas y de atención. El resumen junta lo
 * que el dominio no puede leer (credenciales, métricas, comentarios); el aviso se manda UNA sola vez
 * por alerta (tabla `avisos_enviados`) y se vuelve a permitir si la alerta se resuelve y reaparece.
 * Se marca antes de avisar: si el aviso falla, no se insiste (mejor perder uno que repetirlo).
 */
import { fechaEfectiva } from "../../compartido/estados.ts";
import { instante } from "../../compartido/fechas.ts";
import { REDES, type Red } from "../../compartido/redes.ts";
import type { ModoPublicacion } from "../config.ts";
import { ErrorDominio } from "../dominio/errores.ts";
import {
  type Alerta,
  type ComentariosSinResponder,
  type CredencialConProblema,
  calcularResumen,
  type EntradaEpisodio,
  type LecturaVistas,
  type Resumen,
} from "../dominio/resumen.ts";
import { type Almacen, leerModo } from "../puertos/almacen.ts";
import type { AlmacenMedios } from "../puertos/medios.ts";
import type { Notificador } from "../puertos/notificador.ts";
import type { Publicadores } from "../puertos/publicador.ts";
import type { Reloj } from "../puertos/reloj.ts";
import { ocultar } from "../seguridad/ocultar.ts";
import { sinRutas } from "../seguridad/sin-rutas.ts";
import type { CasosEpisodios } from "./episodios.ts";
import { leerOrigen, type OrigenV1, planear } from "./importar-v1.ts";
import { ultimasVersiones, versionNueva } from "./versiones-video.ts";

const MINUTO = 60_000;
/** Cada cuánto se revisa si hay alertas nuevas que avisar. */
export const INTERVALO_AVISOS_MS = MINUTO;
/** Cada cuánto se vuelve a preguntar a las plataformas si la credencial sigue valiendo. */
export const INTERVALO_CREDENCIALES_MS = 60 * MINUTO;
/** Más que esto de golpe se resume en un solo aviso. */
export const MAXIMO_AVISOS_SUELTOS = 3;

export interface DependenciasAlertas {
  modo: ModoPublicacion;
  raizContenido: string;
  almacen: Almacen;
  medios: AlmacenMedios;
  episodios: CasosEpisodios;
  publicadores: Publicadores;
  reloj: Reloj;
  /** Solo para `ocultar()`. */
  entorno: Record<string, string | undefined>;
  /** Sin él no se avisa fuera de la app. */
  notificador?: Notificador;
  diasListoSinProgramar?: number;
  horasComentario?: number;
  avisar?: (mensaje: string) => void;
}

export function crearCasosAlertas(deps: DependenciasAlertas) {
  const { modo, raizContenido, almacen, medios, episodios, publicadores, reloj, entorno } = deps;
  const { notificador, avisar = () => {} } = deps;
  const limpiar = (texto: string) => sinRutas(ocultar(texto, entorno));
  let comprobadas: { hasta: number; problemas: CredencialConProblema[] } | null = null;
  let ultimoAviso = Number.NEGATIVE_INFINITY;

  async function conflictosV1() {
    if ((await almacen.leer(leerModo)) !== "convivencia") return [];
    let origen: OrigenV1;
    try {
      origen = await leerOrigen(raizContenido);
    } catch (error) {
      // Sin `cola.json` legible no hay nada que comparar.
      if (error instanceof ErrorDominio) return [];
      throw error;
    }
    return (await almacen.leer((tx) => planear(origen, tx))).conflictos;
  }

  /** Falta de variables (al momento) y lo que dijo la última comprobación en la plataforma. */
  function credenciales(usadas: ReadonlySet<Red>): CredencialConProblema[] {
    if (modo !== "real") return [];
    const faltantes = REDES.filter((red) => usadas.has(red)).flatMap((red) => {
      const faltan = publicadores[red].faltantes();
      return faltan.length === 0
        ? []
        : [
            {
              red,
              tipo: "faltante" as const,
              detalle: `Faltan variables de Windows: ${faltan.join(", ")}.`,
            },
          ];
    });
    const conFaltantes = new Set(faltantes.map((f) => f.red));
    const vencidas = (comprobadas?.problemas ?? []).filter(
      (p) => usadas.has(p.red) && !conFaltantes.has(p.red),
    );
    return [...faltantes, ...vencidas];
  }

  /** Pregunta a las plataformas (lectura) como mucho una vez por hora. */
  async function comprobarCredenciales(usadas: ReadonlySet<Red>, senal?: AbortSignal) {
    const ahora = reloj.ahora().getTime();
    if (modo !== "real" || (comprobadas && ahora < comprobadas.hasta)) return;
    const problemas: CredencialConProblema[] = [];
    for (const red of REDES) {
      if (senal?.aborted) return;
      if (!usadas.has(red) || publicadores[red].faltantes().length > 0) continue;
      try {
        const resultado = await publicadores[red].comprobar();
        if (resultado && !resultado.ok) {
          problemas.push({
            red,
            tipo: /reconect/i.test(resultado.mensaje) ? "reconectar" : "vencido",
            detalle: limpiar(resultado.mensaje),
          });
        }
      } catch (error) {
        // Un fallo de red no es una credencial vencida: se anota y se reintenta en la próxima hora.
        avisar(limpiar(`No se pudo comprobar ${red}: ${(error as Error).message}`));
      }
    }
    comprobadas = { hasta: ahora + INTERVALO_CREDENCIALES_MS, problemas };
  }

  async function resumen(): Promise<Resumen> {
    const vistas = await episodios.listar();
    const ultimas = ultimasVersiones((await medios.listar()).videos);
    const conflictos = await conflictosV1();
    const datos = await almacen.leer(async (tx) => ({
      abiertos: await tx.trabajos.abiertos(),
      descartadas: await tx.alertas.descartadas(),
      historial: await tx.metricas.historial(),
      estadosMetricas: await tx.metricas.estados(),
      sinResponder: await tx.comentarios.listar({ sinResponder: true }),
    }));
    const { abiertos, descartadas } = datos;

    const nuevas = new Map<string, number>();
    const entradas: EntradaEpisodio[] = vistas.map((vista) => {
      const nueva = versionNueva(vista.video, ultimas);
      if (nueva) nuevas.set(vista.id, nueva.version);
      const completos = vista.medios.video && (vista.portada === null || vista.medios.portada);
      return {
        episodio: vista,
        huellaActual: completos ? vista.huellaActual : null,
        trabajos: abiertos.filter((t) => t.episodioId === vista.id),
        medios: vista.medios,
        versionNueva: nueva?.version ?? null,
      };
    });

    // Una red «en uso» es la que ya salió de borrador en algún episodio.
    const usadas = new Set(
      REDES.filter((red) => vistas.some((e) => e.redes[red].estado !== "borrador")),
    );
    const sinPermiso = REDES.flatMap((red) => {
      const estado = datos.estadosMetricas.find((e) => e.red === red && e.estado === "sin_permiso");
      return estado
        ? [
            {
              red,
              tipo: "sin_permiso" as const,
              detalle: limpiar(estado.mensaje ?? "Sin permiso."),
            },
          ]
        : [];
    });

    const ultimaLectura = new Map(datos.historial.map((l) => [`${l.episodioId}:${l.red}`, l]));
    const lecturas: LecturaVistas[] = vistas.flatMap((episodio) =>
      REDES.flatMap((red) => {
        const lectura = ultimaLectura.get(`${episodio.id}:${red}`);
        const cifra = lectura?.metricas.vistas;
        return episodio.redes[red].estado === "publicado" && cifra !== null && cifra !== undefined
          ? [{ episodioId: episodio.id, red, fecha: fechaEfectiva(episodio, red), vistas: cifra }]
          : [];
      }),
    );

    const pendientes = new Map<string, ComentariosSinResponder>();
    for (const c of datos.sinResponder) {
      const clave = `${c.episodioId}:${c.red}`;
      const previo = pendientes.get(clave);
      pendientes.set(clave, {
        episodioId: c.episodioId,
        red: c.red,
        cantidad: (previo?.cantidad ?? 0) + 1,
        masAntiguo:
          previo && instante(previo.masAntiguo) <= instante(c.publicadoEn)
            ? previo.masAntiguo
            : c.publicadoEn,
      });
    }

    const calculado = calcularResumen(
      {
        episodios: entradas,
        conflictosV1: conflictos,
        descartadas,
        credenciales: [...credenciales(usadas), ...sinPermiso],
        vistas: lecturas,
        comentarios: [...pendientes.values()],
        ...(deps.diasListoSinProgramar === undefined
          ? {}
          : { diasListoSinProgramar: deps.diasListoSinProgramar }),
        ...(deps.horasComentario === undefined ? {} : { horasComentario: deps.horasComentario }),
      },
      reloj.ahora(),
    );
    // La clave lleva la versión: descartar «hay v2» no debe silenciar la v3.
    const alertas = calculado.alertas
      .map((alerta) =>
        alerta.codigo === "version_nueva_video"
          ? { ...alerta, clave: `${alerta.clave}:v${nuevas.get(alerta.episodioId ?? "")}` }
          : alerta,
      )
      .filter((alerta) => alerta.gravedad === "critica" || !descartadas.has(alerta.clave));
    return { ...calculado, alertas };
  }

  /**
   * Una vez por minuto: renueva la comprobación de credenciales y avisa de las alertas críticas y
   * de atención aún no avisadas. Devuelve cuántas avisó.
   */
  async function revisar(senal?: AbortSignal): Promise<number> {
    const ahora = reloj.ahora().getTime();
    if (ahora - ultimoAviso < INTERVALO_AVISOS_MS) return 0;
    ultimoAviso = ahora;

    await comprobarCredenciales(await redesEnUso(), senal);
    if (!notificador) return 0;
    const { alertas } = await resumen();
    const avisables = alertas.filter((a) => a.gravedad !== "info");
    const vigentes = new Set(avisables.map((a) => a.clave));

    const nuevas = await almacen.transaccion(async (tx) => {
      const enviados = await tx.avisos.enviados();
      await tx.avisos.olvidar([...enviados].filter((clave) => !vigentes.has(clave)));
      const pendientes = avisables.filter((a) => !enviados.has(a.clave));
      await tx.avisos.marcar(
        pendientes.map((a) => a.clave),
        reloj.ahora().toISOString(),
      );
      return pendientes;
    });
    if (nuevas.length === 0 || senal?.aborted) return 0;

    const avisos =
      nuevas.length > MAXIMO_AVISOS_SUELTOS
        ? [
            {
              titulo: "Centro de publicación",
              texto: `${nuevas.length} alertas nuevas: ${nuevas.filter((a) => a.gravedad === "critica").length} críticas.`,
            },
          ]
        : nuevas.map((a: Alerta) => ({ titulo: a.titulo, texto: a.detalle }));
    for (const aviso of avisos) {
      try {
        await notificador.avisar(aviso);
      } catch (error) {
        avisar(limpiar(`No se pudo mostrar el aviso: ${(error as Error).message}`));
      }
    }
    return nuevas.length;
  }

  async function redesEnUso(): Promise<Set<Red>> {
    const lista = await almacen.leer((tx) => tx.episodios.listar());
    return new Set(REDES.filter((red) => lista.some((e) => e.redes[red].estado !== "borrador")));
  }

  return { resumen, revisar };
}

export type CasosAlertas = ReturnType<typeof crearCasosAlertas>;
