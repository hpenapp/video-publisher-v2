/** Consultas y mutaciones (TanStack Query). Sondeo: 1,5 s con subidas activas, 30 s sin ellas. */
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { FiltroComentarios } from "../../compartido/comentarios.ts";
import { api, ErrorApi } from "./cliente.ts";
import type { RangoDias } from "./tipos.ts";

export const SONDEO_ACTIVO_MS = 1500;
export const SONDEO_REPOSO_MS = 30_000;

export const claves = {
  config: ["config"] as const,
  sesion: ["sesion"] as const,
  episodios: ["episodios"] as const,
  episodio: (id: string) => ["episodio", id] as const,
  trabajos: ["trabajos"] as const,
  /** Cuelga de `trabajos`: invalidar `trabajos` también refresca esta. */
  trabajosTodos: ["trabajos", "todos"] as const,
  resumen: ["resumen"] as const,
  bitacora: (episodio: string, evento: string) => ["bitacora", episodio, evento] as const,
  conexiones: ["conexiones"] as const,
  importacion: ["importacion"] as const,
  descubrimiento: ["descubrimiento"] as const,
  entrantes: ["entrantes"] as const,
  metricasTodas: ["metricas"] as const,
  metricas: (dias: number) => ["metricas", dias] as const,
  mejoresHoras: ["metricas", "mejores-horas"] as const,
  /** Fuera de `metricas`: invalidarlas no debe volver a preguntar a Zernio. */
  externos: ["externos"] as const,
  embudo: ["embudo"] as const,
  comentariosTodos: ["comentarios"] as const,
  comentarios: (filtro: FiltroComentarios) => ["comentarios", "lista", filtro] as const,
  comentariosContadores: ["comentarios", "contadores"] as const,
};

export const intervaloDeSondeo = (hayActivos: boolean) =>
  hayActivos ? SONDEO_ACTIVO_MS : SONDEO_REPOSO_MS;

export function useConfig() {
  return useQuery({ queryKey: claves.config, queryFn: api.config, staleTime: 60_000 });
}

export function useSesion() {
  return useQuery({ queryKey: claves.sesion, queryFn: api.sesion, staleTime: 60_000 });
}

/** Trabajos abiertos. Al terminar los últimos, refresca los episodios. */
export function useTrabajosAbiertos() {
  const cliente = useQueryClient();
  const consulta = useQuery({
    queryKey: claves.trabajos,
    queryFn: api.trabajosAbiertos,
    refetchInterval: (q) => intervaloDeSondeo((q.state.data?.trabajos.length ?? 0) > 0),
  });
  const cantidad = consulta.data?.trabajos.length ?? 0;
  const anterior = useRef(cantidad);
  useEffect(() => {
    if (anterior.current > 0 && cantidad === 0) {
      void cliente.invalidateQueries({ queryKey: claves.episodios });
      void cliente.invalidateQueries({ queryKey: ["episodio"] });
      void cliente.invalidateQueries({ queryKey: claves.resumen });
      void cliente.invalidateQueries({ queryKey: claves.trabajosTodos });
    }
    anterior.current = cantidad;
  }, [cantidad, cliente]);
  return consulta;
}

/** El sondeo de trabajos no llega al servidor. Misma consulta, sin repetir sus efectos. */
export function useSinConexion(): boolean {
  const { error } = useQuery({ queryKey: claves.trabajos, queryFn: api.trabajosAbiertos });
  return error instanceof ErrorApi && error.codigo === "sin_conexion";
}

export function useHayActivos(): boolean {
  const { data } = useQuery({
    queryKey: claves.trabajos,
    queryFn: api.trabajosAbiertos,
    refetchInterval: (q) => intervaloDeSondeo((q.state.data?.trabajos.length ?? 0) > 0),
  });
  return (data?.trabajos.length ?? 0) > 0;
}

export function useEpisodios() {
  const hayActivos = useHayActivos();
  return useQuery({
    queryKey: claves.episodios,
    queryFn: api.episodios,
    refetchInterval: intervaloDeSondeo(hayActivos),
  });
}

export function useEpisodio(id: string | undefined) {
  const hayActivos = useHayActivos();
  return useQuery({
    queryKey: claves.episodio(id ?? ""),
    queryFn: () => api.episodio(id ?? ""),
    enabled: id !== undefined,
    refetchInterval: intervaloDeSondeo(hayActivos),
  });
}

export function useDescubrimiento(activo: boolean) {
  return useQuery({
    queryKey: claves.descubrimiento,
    queryFn: api.descubrimiento,
    enabled: activo,
    staleTime: 30_000,
  });
}

/** Los últimos trabajos (abiertos y terminados): alimenta el centro de notificaciones. */
export function useTrabajosTodos() {
  const hayActivos = useHayActivos();
  return useQuery({
    queryKey: claves.trabajosTodos,
    queryFn: api.trabajos,
    refetchInterval: intervaloDeSondeo(hayActivos),
  });
}

/** KPIs, huecos y alertas. Cambia poco: se repite cada 30 s y al terminar las subidas. */
export function useResumen() {
  return useQuery({
    queryKey: claves.resumen,
    queryFn: api.resumen,
    refetchInterval: SONDEO_REPOSO_MS,
  });
}

/** Analytics por rango. Las lecturas llegan cada hora o más: se vuelve a pedir cada 5 minutos. */
export function useMetricas(dias: RangoDias) {
  return useQuery({
    queryKey: claves.metricas(dias),
    queryFn: () => api.metricas(dias),
    refetchInterval: 300_000,
  });
}

export function useMejoresHoras(activo = true) {
  return useQuery({
    queryKey: claves.mejoresHoras,
    queryFn: api.mejoresHoras,
    enabled: activo,
    staleTime: 300_000,
  });
}

/** Posts externos de Instagram y TikTok por vincular; solo se piden con el diálogo abierto. */
export function useExternos(activo: boolean) {
  return useQuery({
    queryKey: claves.externos,
    queryFn: api.externos,
    enabled: activo,
    staleTime: 30_000,
  });
}

/** La bitácora, de la más reciente a la más antigua, con «Cargar más». */
export function useBitacora(episodio: string, evento: string) {
  return useInfiniteQuery({
    queryKey: claves.bitacora(episodio, evento),
    queryFn: ({ pageParam }) =>
      api.bitacora({
        ...(pageParam === null ? {} : { cursor: pageParam }),
        ...(episodio === "" ? {} : { episodio }),
        ...(evento === "" ? {} : { evento }),
        limite: 50,
      }),
    initialPageParam: null as number | null,
    getNextPageParam: (ultima) => ultima.siguiente,
  });
}

export function useConexiones() {
  return useQuery({ queryKey: claves.conexiones, queryFn: api.conexiones, staleTime: 15_000 });
}

export function useImportacion() {
  return useQuery({
    queryKey: claves.importacion,
    queryFn: api.importacion,
    staleTime: 0,
    retry: false,
  });
}

/** La bandeja «Por revisar»: alimenta la pestaña y su contador. */
export function useEntrantes() {
  return useQuery({
    queryKey: claves.entrantes,
    queryFn: api.entrantes,
    refetchInterval: SONDEO_REPOSO_MS,
  });
}

/** La bandeja cambia con el sondeo del servidor (cada 10 min): se vuelve a pedir cada minuto. */
export function useComentarios(filtro: FiltroComentarios) {
  return useQuery({
    queryKey: claves.comentarios(filtro),
    queryFn: () => api.comentarios(filtro),
    refetchInterval: 60_000,
  });
}

/** Contadores para la navegación. */
export function useContadoresComentarios() {
  return useQuery({
    queryKey: claves.comentariosContadores,
    queryFn: api.contadoresComentarios,
    refetchInterval: 60_000,
  });
}

/** Embudo y novedades de la fábrica; el servidor escanea solo cada minuto. */
export function useEmbudo() {
  return useQuery({
    queryKey: claves.embudo,
    queryFn: api.embudo,
    refetchInterval: SONDEO_REPOSO_MS,
    retry: false,
  });
}
