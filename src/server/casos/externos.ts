/**
 * Publicaciones externas de Instagram y TikTok: listar las de Zernio contra los episodios que
 * quedaron sin vincular, pedir una resincronización y vincular una (a mano). Vincular solo guarda el
 * `idRemoto`: desde ahí las métricas las lee el recolector de siempre.
 */

import { fechaEfectiva } from "../../compartido/estados.ts";
import {
  type PendienteExterno,
  type PostExterno,
  REDES_EXTERNAS,
  type RedExterna,
  type ResultadoSincronizarExternos,
  type ResultadoVincularExterno,
  sugerirPost,
  type VistaExternos,
  vincularExterno,
} from "../../compartido/externos.ts";
import type { ModoPublicacion } from "../config.ts";
import { ErrorDominio } from "../dominio/errores.ts";
import type { Almacen } from "../puertos/almacen.ts";
import type { ClienteExternos } from "../puertos/externos.ts";
import type { Reloj } from "../puertos/reloj.ts";
import { ocultar } from "../seguridad/ocultar.ts";
import { sinRutas } from "../seguridad/sin-rutas.ts";
import type { CasosMetricas } from "./metricas.ts";

export interface DependenciasCasosExternos {
  modo: ModoPublicacion;
  almacen: Almacen;
  cliente: ClienteExternos | null;
  metricas: Pick<CasosMetricas, "actualizar">;
  reloj: Reloj;
  /** Solo para `ocultar()`. */
  entorno: Record<string, string | undefined>;
}

export function crearCasosExternos(deps: DependenciasCasosExternos) {
  const { modo, almacen, cliente, metricas, reloj, entorno } = deps;
  const limpiar = (texto: string) => sinRutas(ocultar(texto, entorno));
  const inactivo = () => modo === "desactivada" || !cliente?.disponible();

  return {
    async listar(senal?: AbortSignal): Promise<VistaExternos> {
      const posts: Record<RedExterna, PostExterno[]> = { instagram: [], tiktok: [] };
      const errores: VistaExternos["errores"] = {};
      if (inactivo() || !cliente) {
        return { modo, disponible: false, pendientes: [], posts, errores };
      }
      const episodios = await almacen.leer((tx) => tx.episodios.listar());
      const pendientes: PendienteExterno[] = [];
      for (const red of REDES_EXTERNAS) {
        const vinculados = new Set<string>();
        for (const episodio of episodios) {
          const id = episodio.redes[red].idRemoto;
          if (id !== null) vinculados.add(id);
        }
        try {
          const todos = await cliente.listar(red, senal);
          posts[red] = todos.filter((post) => !vinculados.has(post.id));
        } catch (error) {
          errores[red] = limpiar((error as Error).message);
        }
        const libres = new Set(posts[red].map((post) => post.id));
        for (const episodio of episodios) {
          const publicacion = episodio.redes[red];
          if (publicacion.idRemoto !== null) continue;
          if (publicacion.estado !== "publicado" && publicacion.estado !== "programado") continue;
          const sugerencia = sugerirPost(
            episodio,
            red,
            posts[red].filter((post) => libres.has(post.id)),
          );
          // Un post sugerido a un episodio no se vuelve a sugerir a otro.
          if (sugerencia) libres.delete(sugerencia.postId);
          pendientes.push({
            episodioId: episodio.id,
            numero: episodio.numero,
            red,
            fechaEfectiva: fechaEfectiva(episodio, red),
            urlActual: publicacion.url,
            textoEpisodio: publicacion.texto,
            sugerencia,
          });
        }
      }
      return { modo, disponible: true, pendientes, posts, errores };
    },

    async sincronizar(
      red?: RedExterna,
      senal?: AbortSignal,
    ): Promise<ResultadoSincronizarExternos> {
      const iniciadas: RedExterna[] = [];
      const errores: ResultadoSincronizarExternos["errores"] = {};
      if (inactivo() || !cliente) return { iniciadas, modo, errores };
      for (const actual of red ? [red] : REDES_EXTERNAS) {
        try {
          if (await cliente.sincronizar(actual, senal)) iniciadas.push(actual);
        } catch (error) {
          errores[actual] = limpiar((error as Error).message);
        }
      }
      return { iniciadas, modo, errores };
    },

    async vincular(
      peticion: {
        episodioId: string;
        red: RedExterna;
        idRemoto: string;
        url?: string | null | undefined;
        actor: string;
      },
      senal?: AbortSignal,
    ): Promise<ResultadoVincularExterno> {
      const { episodioId, red, actor } = peticion;
      const idRemoto = peticion.idRemoto.trim();
      const guardado = await almacen.transaccion(async (tx) => {
        const episodio = await tx.episodios.obtener(episodioId);
        if (!episodio) throw new ErrorDominio("no_encontrado", "No existe ese episodio.");
        const ocupado = (await tx.episodios.listar()).some(
          (otro) => otro.id !== episodio.id && otro.redes[red].idRemoto === idRemoto,
        );
        if (ocupado) {
          throw new ErrorDominio("bloqueado", "Ese post ya está vinculado a otro episodio.");
        }
        const nuevo = vincularExterno(
          episodio,
          { red, idRemoto, url: peticion.url },
          { trabajosAbiertos: await tx.trabajos.abiertos(episodio.id) },
        );
        if (nuevo instanceof ErrorDominio) throw nuevo;
        const actualizado = await tx.episodios.actualizar(nuevo, episodio.version);
        await tx.bitacora.agregar({
          ts: reloj.ahora().toISOString(),
          evento: "vinculacion-externa",
          origen: "v2",
          actor,
          episodioId: episodio.id,
          red,
          datos: { idRemoto, url: actualizado.redes[red].url },
        });
        return actualizado;
      });
      // Una lectura pasajera fallida no deshace la vinculación: el barrido normal lo reintenta.
      let lecturas = 0;
      try {
        lecturas = (await metricas.actualizar({ red, episodioId }, senal)).lecturas;
      } catch {
        lecturas = 0;
      }
      return {
        episodioId,
        red,
        idRemoto,
        url: guardado.redes[red].url,
        lecturas,
      };
    },
  };
}

export type CasosExternos = ReturnType<typeof crearCasosExternos>;
