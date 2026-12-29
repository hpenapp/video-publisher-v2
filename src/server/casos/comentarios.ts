/**
 * Bandeja de comentarios (Instagram y TikTok vía Zernio). El sondeo solo lee, como mucho cada 10 min,
 * respeta 60 peticiones por minuto (usa la mitad) y la señal de apagado. Los comentarios son
 * contenido de terceros: se guardan tal cual y la interfaz los pinta siempre como texto.
 * Responder es una acción PÚBLICA en nombre del usuario: solo se hace desde `responder()`, con
 * confirmación explícita, de una en una y con una `Idempotency-Key` fija por comentario.
 */
import type {
  BandejaComentarios,
  Comentario,
  EstadoComentariosRed,
  FiltroComentarios,
} from "../../compartido/comentarios.ts";
import { fechaEfectiva } from "../../compartido/estados.ts";
import { instante } from "../../compartido/fechas.ts";
import type { Red } from "../../compartido/redes.ts";
import type { ModoPublicacion } from "../config.ts";
import { ErrorDominio } from "../dominio/errores.ts";
import type { Almacen } from "../puertos/almacen.ts";
import type { ClienteComentarios } from "../puertos/comentarios.ts";
import { ErrorPublicacion } from "../puertos/publicador.ts";
import type { Reloj } from "../puertos/reloj.ts";
import { ocultar } from "../seguridad/ocultar.ts";
import { sinRutas } from "../seguridad/sin-rutas.ts";

const MINUTO = 60_000;
const DIA = 24 * 60 * MINUTO;
/** Las listas de Zernio pueden retrasarse hasta 10 min: preguntar más seguido no aporta nada. */
export const INTERVALO_COMENTARIOS_MS = 10 * MINUTO;
/** Zernio admite 60 por minuto en total; esta parte deja margen al resto. */
export const MAXIMO_LECTURAS_POR_MINUTO = 30;
/** Solo se miran los posts publicados en este plazo. */
export const DIAS_CON_COMENTARIOS = 30;

const REDES_CON_COMENTARIOS: readonly Red[] = ["instagram", "tiktok"];

export interface DependenciasComentarios {
  modo: ModoPublicacion;
  almacen: Almacen;
  /** `null`: sin camino a la red (todo menos `real`). */
  cliente: ClienteComentarios | null;
  reloj: Reloj;
  /** Solo para `ocultar()`. */
  entorno: Record<string, string | undefined>;
  avisar?: (mensaje: string) => void;
  /** Para las pruebas. */
  intervaloMs?: number;
  maximoPorMinuto?: number;
}

const idLocal = (red: Red, idRemoto: string) => `${red}:${idRemoto}`;
const idRemotoDe = (id: string) => id.slice(id.indexOf(":") + 1);

export function crearCasosComentarios(deps: DependenciasComentarios) {
  const { modo, almacen, cliente, reloj, entorno, avisar = () => {} } = deps;
  const intervalo = deps.intervaloMs ?? INTERVALO_COMENTARIOS_MS;
  const maximo = deps.maximoPorMinuto ?? MAXIMO_LECTURAS_POR_MINUTO;
  const limpiar = (texto: string) => sinRutas(ocultar(texto, entorno));
  const enviadas: number[] = [];
  const respondiendo = new Set<string>();
  /**
   * Respuestas que Zernio ya publicó pero que no se pudieron anotar aquí. Hasta el siguiente sondeo
   * (que las reconoce como propias) no se ofrece «responder» de nuevo ese comentario.
   */
  const sinAnotar = new Map<string, { ts: string; texto: string }>();
  let ultimoSondeo = Number.NEGATIVE_INFINITY;
  /** Desde dónde seguir si hay más posts que peticiones por minuto. */
  let cursor = 0;

  /** Devuelve cuántos comentarios nuevos guardó. */
  async function sondear(senal?: AbortSignal): Promise<number> {
    if (modo !== "real" || !cliente?.disponible()) return 0;
    const ahora = reloj.ahora().getTime();
    if (ahora - ultimoSondeo < intervalo) return 0;
    ultimoSondeo = ahora;

    const episodios = await almacen.leer((tx) => tx.episodios.listar());
    const objetivos = episodios
      .flatMap((episodio) =>
        REDES_CON_COMENTARIOS.flatMap((red) => {
          const { estado, idRemoto } = episodio.redes[red];
          const fecha = instante(fechaEfectiva(episodio, red));
          return estado === "publicado" &&
            idRemoto !== null &&
            ahora - fecha <= DIAS_CON_COMENTARIOS * DIA
            ? [{ episodioId: episodio.id, red, postRemoto: idRemoto, fecha }]
            : [];
        }),
      )
      .sort((a, b) => b.fecha - a.fecha);

    const sinAcceso = new Set<Red>();
    let nuevos = 0;
    // Lo pendiente de anotar se resuelve con esta lectura; si no, volverá a verse en el siguiente.
    sinAnotar.clear();
    const total = objetivos.length;
    for (let i = 0; i < total; i += 1) {
      if (senal?.aborted) return nuevos;
      const objetivo = objetivos[(cursor + i) % total];
      if (!objetivo || sinAcceso.has(objetivo.red)) continue;
      while (enviadas.length > 0 && (enviadas[0] ?? 0) <= ahora - MINUTO) enviadas.shift();
      if (enviadas.length >= maximo) {
        // Se sigue por aquí en el próximo sondeo, sin saltarse a nadie.
        cursor = (cursor + i) % total;
        return nuevos;
      }
      enviadas.push(ahora);
      const ts = reloj.ahora().toISOString();
      let estado: EstadoComentariosRed;
      try {
        const lectura = await cliente.leer(
          { red: objetivo.red, postRemoto: objetivo.postRemoto },
          senal,
        );
        if (lectura.estado === "ok") {
          estado = { red: objetivo.red, estado: "ok", mensaje: null, intentadoEn: ts };
          const comentarios: Comentario[] = lectura.comentarios.map((c) => ({
            id: idLocal(objetivo.red, c.id),
            episodioId: objetivo.episodioId,
            red: objetivo.red,
            postRemoto: objetivo.postRemoto,
            autor: c.autor,
            texto: c.texto,
            publicadoEn: c.creadoEn,
            vistoEn: ts,
            leido: false,
            respondidoEn: c.respondidoEn,
            respuesta: c.respuesta,
          }));
          nuevos += await almacen.transaccion(async (tx) => {
            const guardados = await tx.comentarios.guardarNuevos(comentarios);
            // Respondidos desde fuera de la app (o en otra sesión).
            for (const c of comentarios) {
              if (c.respondidoEn) {
                await tx.comentarios.marcarRespondido(c.id, c.respondidoEn, c.respuesta);
              }
            }
            await tx.comentarios.guardarEstado(estado);
            return guardados;
          });
          continue;
        }
        sinAcceso.add(objetivo.red);
        estado = {
          red: objetivo.red,
          estado: lectura.estado,
          mensaje: limpiar(lectura.mensaje),
          intentadoEn: ts,
        };
      } catch (error) {
        // Apagado a medias: no se anota como fallo.
        if (senal?.aborted) return nuevos;
        const mensaje = limpiar((error as Error).message);
        avisar(`No se pudieron leer los comentarios de ${objetivo.red}: ${mensaje}`);
        estado = { red: objetivo.red, estado: "error", mensaje, intentadoEn: ts };
      }
      await almacen.transaccion((tx) => tx.comentarios.guardarEstado(estado));
    }
    cursor = 0;
    return nuevos;
  }

  /** Muestra como respondido lo ya publicado que no pudo guardarse. */
  function conRespuestaPendiente(c: Comentario): Comentario {
    const pendiente = sinAnotar.get(c.id);
    return pendiente && c.respondidoEn === null
      ? { ...c, leido: true, respondidoEn: pendiente.ts, respuesta: pendiente.texto }
      : c;
  }

  async function bandeja(filtro: FiltroComentarios = {}): Promise<BandejaComentarios> {
    return almacen.leer(async (tx) => ({
      comentarios: (await tx.comentarios.listar(filtro)).map(conRespuestaPendiente),
      estados: await tx.comentarios.estados(),
      noLeidos: await tx.comentarios.contarNoLeidos(),
      sinResponder: (await tx.comentarios.listar({ sinResponder: true })).length,
    }));
  }

  async function contadores(): Promise<{ noLeidos: number; sinResponder: number }> {
    const { noLeidos, sinResponder } = await bandeja({ sinResponder: true });
    return { noLeidos, sinResponder: sinResponder };
  }

  async function marcarLeidos(ids?: readonly string[]): Promise<void> {
    await almacen.transaccion((tx) => tx.comentarios.marcarLeidos(ids));
  }

  /**
   * Respuesta PÚBLICA: exige `confirmado` y que el comentario siga sin respuesta. La clave de
   * idempotencia es fija por comentario: un reintento tras un corte no puede duplicarla.
   */
  async function responder(
    id: string,
    entrada: { texto: string; confirmado: boolean },
  ): Promise<Comentario> {
    if (entrada.confirmado !== true) {
      throw new ErrorDominio("datos_invalidos", "Confirma la respuesta antes de enviarla.");
    }
    const texto = entrada.texto.trim();
    if (texto === "") throw new ErrorDominio("datos_invalidos", "Escribe la respuesta.");
    if (modo !== "real" || !cliente) {
      throw new ErrorDominio(
        "publicacion_desactivada",
        "Responder comentarios solo funciona con publicación real y Zernio.",
      );
    }
    const comentario = await almacen.leer((tx) => tx.comentarios.obtener(id));
    if (!comentario) throw new ErrorDominio("no_encontrado", "No existe ese comentario.");
    if (comentario.respondidoEn !== null || respondiendo.has(id) || sinAnotar.has(id)) {
      throw new ErrorDominio("bloqueado", "Este comentario ya tiene una respuesta.");
    }
    respondiendo.add(id);
    try {
      await cliente.responder({
        red: comentario.red,
        postRemoto: comentario.postRemoto,
        comentarioId: idRemotoDe(comentario.id),
        texto,
        clave: `vp-respuesta-${comentario.id}`,
      });
    } catch (error) {
      respondiendo.delete(id);
      const mensaje = limpiar((error as Error).message);
      if (error instanceof ErrorPublicacion && error.tipo === "incierto") {
        throw new ErrorDominio(
          "servicio_externo",
          `${mensaje} Si reintentas con el mismo texto no se duplica.`,
        );
      }
      throw new ErrorDominio("servicio_externo", mensaje);
    }
    const ts = reloj.ahora().toISOString();
    const anotar = () =>
      almacen.transaccion(async (tx) => {
        await tx.comentarios.marcarRespondido(comentario.id, ts, texto);
        await tx.bitacora.agregar({
          ts,
          evento: "comentario-respondido",
          origen: "v2",
          actor: "usuario",
          episodioId: comentario.episodioId,
          red: comentario.red,
          // El texto de la respuesta queda en la bandeja, no en la bitácora.
          datos: { comentario: comentario.id },
        });
      });
    try {
      try {
        await anotar();
      } catch {
        // La respuesta YA es pública: se reintenta una vez la escritura local.
        await anotar();
      }
    } catch {
      // Sigue sin poder guardarse: se deja constancia para no ofrecer responder otra vez hasta que
      // el próximo sondeo reconozca la respuesta (la Idempotency-Key tampoco la duplicaría).
      sinAnotar.set(comentario.id, { ts, texto });
      throw new ErrorDominio(
        "servicio_externo",
        "La respuesta se publicó, pero no se pudo guardar aquí. Se confirmará en el próximo sondeo; no la repitas.",
      );
    } finally {
      respondiendo.delete(id);
    }
    return { ...comentario, leido: true, respondidoEn: ts, respuesta: texto };
  }

  return { sondear, bandeja, contadores, marcarLeidos, responder };
}

export type CasosComentarios = ReturnType<typeof crearCasosComentarios>;
