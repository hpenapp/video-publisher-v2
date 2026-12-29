/**
 * Sondeo de los posts programados en Zernio y de YouTube «Por confirmar» (no hay webhooks: la
 * app es local). Consulta `GET /posts/{id}` (Zernio) o `videos.list?part=status` (YouTube, solo
 * si la fecha ya pasó) y pasa la publicación a `publicado` (con enlace) o `error`. No sondea lo ya
 * terminado, consulta poco lo que falta mucho y respeta el límite de 60 peticiones por minuto.
 */
import { aplicarVeredictoRemoto, fechaEfectiva } from "../../compartido/estados.ts";
import { instante } from "../../compartido/fechas.ts";
import { REDES, type Red } from "../../compartido/redes.ts";
import type { Almacen } from "../puertos/almacen.ts";
import type { Publicadores } from "../puertos/publicador.ts";
import type { Reloj } from "../puertos/reloj.ts";
import { ocultar } from "../seguridad/ocultar.ts";
import { sinRutas } from "../seguridad/sin-rutas.ts";

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
/** Con más de esto por delante, se consulta con calma. */
export const LEJOS_MS = 3 * HORA;
export const INTERVALO_LEJOS_MS = 30 * MINUTO;
export const INTERVALO_CERCA_MS = 5 * MINUTO;
export const INTERVALO_VENCIDO_MS = MINUTO;
/** Zernio permite 60 por minuto en total; el tope de 40 deja margen para publicar y comprobar. */
export const MAXIMO_POR_MINUTO = 40;
/** Cada cuánto se vuelve a revisar qué toca consultar. */
const BARRIDO_MS = 10_000;

/** Cada cuánto consultar un post según lo que falta para su fecha. */
export function intervaloDeSondeo(msHastaLaFecha: number): number {
  if (msHastaLaFecha > LEJOS_MS) return INTERVALO_LEJOS_MS;
  return msHastaLaFecha > 0 ? INTERVALO_CERCA_MS : INTERVALO_VENCIDO_MS;
}

export interface DependenciasSondeo {
  almacen: Almacen;
  publicadores: Publicadores;
  reloj: Reloj;
  /** Solo para `ocultar()`. */
  entorno: Record<string, string | undefined>;
  avisar?: (mensaje: string) => void;
  /** Para las pruebas. */
  maximoPorMinuto?: number;
}

export function crearSondeoRemoto(deps: DependenciasSondeo) {
  const { almacen, publicadores, reloj, entorno, avisar = () => {} } = deps;
  const maximo = deps.maximoPorMinuto ?? MAXIMO_POR_MINUTO;
  const limpiar = (texto: string) => sinRutas(ocultar(texto, entorno));
  const ultimaConsulta = new Map<string, number>();
  const enviadas: number[] = [];
  let ultimoBarrido = Number.NEGATIVE_INFINITY;

  /** Devuelve cuántas consultas hizo. */
  async function sondear(senal?: AbortSignal): Promise<number> {
    const ahora = reloj.ahora().getTime();
    if (ahora - ultimoBarrido < BARRIDO_MS) return 0;
    ultimoBarrido = ahora;

    const episodios = await almacen.leer((tx) => tx.episodios.listar());
    let hechas = 0;
    const vigentes = new Set<string>();
    for (const episodio of episodios) {
      for (const red of REDES) {
        if (senal?.aborted) return hechas;
        const publicador = publicadores[red];
        const publicacion = episodio.redes[red];
        if (!publicador.consultar) continue;
        if (publicacion.estado !== "programado" || publicacion.idRemoto === null) continue;
        if (publicador.faltantes().length > 0) continue;
        const falta = instante(fechaEfectiva(episodio, red)) - ahora;
        if (publicador.sondearSoloVencidos && falta > 0) continue;
        const clave = `${episodio.id}:${red}:${publicacion.ciclo}:${publicacion.idRemoto}`;
        vigentes.add(clave);
        const previa = ultimaConsulta.get(clave);
        if (previa !== undefined && ahora - previa < intervaloDeSondeo(falta)) continue;

        while (enviadas.length > 0 && (enviadas[0] ?? 0) <= ahora - MINUTO) enviadas.shift();
        if (enviadas.length >= maximo) return hechas;
        enviadas.push(ahora);
        ultimaConsulta.set(clave, ahora);
        hechas += 1;
        await consultar(episodio.id, red, publicacion.idRemoto, publicador.consultar, senal);
      }
    }
    // Lo que ya terminó no se vuelve a mirar ni se queda en memoria.
    for (const clave of ultimaConsulta.keys())
      if (!vigentes.has(clave)) ultimaConsulta.delete(clave);
    return hechas;
  }

  async function consultar(
    episodioId: string,
    red: Red,
    idRemoto: string,
    pedir: NonNullable<Publicadores[Red]["consultar"]>,
    senal?: AbortSignal,
  ): Promise<void> {
    let estado: Awaited<ReturnType<typeof pedir>>;
    try {
      estado = await pedir(idRemoto, senal);
    } catch (error) {
      // Red caída o 5xx: se reintenta en el siguiente turno, sin tocar nada.
      avisar(limpiar(`No se pudo consultar ${red}:${(error as Error).message}`));
      return;
    }
    if (estado.estado === "pendiente") return;
    const veredicto =
      estado.estado === "publicado"
        ? ({
            tipo: "publicado",
            url: estado.url === null ? null : ocultar(estado.url, entorno),
          } as const)
        : ({ tipo: "error", mensaje: limpiar(estado.mensaje) } as const);
    try {
      await almacen.transaccion(async (tx) => {
        const episodio = await tx.episodios.obtener(episodioId);
        const publicacion = episodio?.redes[red];
        // Si mientras tanto se restableció o se marcó a mano, no se pisa.
        if (
          !episodio ||
          publicacion?.estado !== "programado" ||
          publicacion.idRemoto !== idRemoto
        ) {
          return;
        }
        await tx.episodios.actualizar(
          aplicarVeredictoRemoto(episodio, red, veredicto),
          episodio.version,
        );
        await tx.bitacora.agregar({
          ts: reloj.ahora().toISOString(),
          evento: "estado-remoto",
          origen: "v2",
          actor: "sondeo",
          episodioId,
          red,
          datos: {
            resultado: veredicto.tipo,
            ...(veredicto.tipo === "error" ? { error: veredicto.mensaje } : {}),
          },
        });
      });
    } catch (error) {
      // Un conflicto de versión (alguien editó a la vez) se resuelve en la próxima consulta.
      avisar(limpiar(`No se guardó el estado de ${red}: ${(error as Error).message}`));
      ultimaConsulta.clear();
    }
  }

  return { sondear };
}

export type SondeoRemoto = ReturnType<typeof crearSondeoRemoto>;
