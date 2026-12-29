/**
 * Métricas: recolector periódico, panel de Analytics y mejores horas. El recolector solo lee
 * (nunca publica), solo mira publicaciones `publicado`, se espacia según su antigüedad, respeta el
 * límite de peticiones y la señal de apagado, y no insiste en las redes sin permiso.
 */
import { fechaEfectiva } from "../../compartido/estados.ts";
import { diaCdmx, instante, sumarDias } from "../../compartido/fechas.ts";
import {
  agruparFranjas,
  CAMPOS_METRICA,
  diaYHoraLocal,
  type EstadoMetricasRed,
  type FilaEpisodioMetricas,
  type Franja,
  franjaUtcALocal,
  interacciones,
  type LecturaMetricas,
  type MejoresHorasRed,
  type Metricas,
  MINIMO_PUBLICACIONES_MEDIDAS,
  mejoresFranjas,
  type PanelMetricas,
  type PuntoSerie,
  type RangoDias,
  type RedDeEpisodio,
  type RedMetricas,
  type ResultadoActualizarMetricas,
  sumarMetricas,
} from "../../compartido/metricas.ts";
import { REDES, type Red } from "../../compartido/redes.ts";
import type { Episodio } from "../../compartido/tipos.ts";
import type { ModoPublicacion } from "../config.ts";
import type { Almacen } from "../puertos/almacen.ts";
import type { FranjaRemota, Publicadores } from "../puertos/publicador.ts";
import type { Reloj } from "../puertos/reloj.ts";
import { ocultar } from "../seguridad/ocultar.ts";
import { sinRutas } from "../seguridad/sin-rutas.ts";

const MINUTO = 60_000;
const HORA = 60 * MINUTO;
const DIA = 24 * HORA;

/** Primer día: cada hora; primera semana: cada 6 h; después: cada 24 h. */
export function intervaloDeMetricas(antiguedadMs: number): number {
  if (antiguedadMs < DIA) return HORA;
  return antiguedadMs < 7 * DIA ? 6 * HORA : DIA;
}

/** Una red sin permiso se vuelve a probar como mucho una vez al día. */
export const INTERVALO_SIN_PERMISO_MS = DIA;
/** Zernio admite 60 por minuto (y 60 por 10 s en analytics); el tope deja margen al resto. */
export const MAXIMO_LECTURAS_POR_MINUTO = 30;
const BARRIDO_MS = 10_000;
/** Al llegar al tope por minuto, el siguiente barrido es en 5 s (no en cada vuelta). */
const REANUDAR_MS = 5000;
/** Las mejores horas de Zernio cambian despacio: se guardan una hora. */
const CACHE_ZERNIO_MS = HORA;

export function proximaLectura(
  estado: EstadoMetricasRed | undefined,
  antiguedadMs: number,
): number {
  if (!estado) return Number.NEGATIVE_INFINITY;
  const espera = intervaloDeMetricas(antiguedadMs);
  return (
    instante(estado.intentadoEn) +
    (estado.estado === "sin_permiso" ? Math.max(espera, INTERVALO_SIN_PERMISO_MS) : espera)
  );
}

export interface DependenciasRecolector {
  modo: ModoPublicacion;
  almacen: Almacen;
  publicadores: Publicadores;
  reloj: Reloj;
  /** Solo para `ocultar()`. */
  entorno: Record<string, string | undefined>;
  avisar?: (mensaje: string) => void;
  /** Para las pruebas. */
  maximoPorMinuto?: number;
}

export function crearRecolectorMetricas(deps: DependenciasRecolector) {
  const { modo, almacen, publicadores, reloj, entorno, avisar = () => {} } = deps;
  const maximo = deps.maximoPorMinuto ?? MAXIMO_LECTURAS_POR_MINUTO;
  const limpiar = (texto: string) => sinRutas(ocultar(texto, entorno));
  const enviadas: number[] = [];
  let ultimoBarrido = Number.NEGATIVE_INFINITY;

  let enCurso: Promise<number> | null = null;

  /**
   * Un barrido sobre los episodios publicados. Con `forzar` ignora el intervalo normal y el
   * bloqueo de `sin_permiso`; `red` limita la pasada a una sola red y `episodioId` a un episodio.
   */
  async function barrer(opciones: {
    forzar: boolean;
    red?: Red;
    episodioId?: string;
    senal?: AbortSignal;
  }): Promise<number> {
    const { forzar, red: soloRed, episodioId: soloEpisodio, senal } = opciones;
    const ahora = reloj.ahora().getTime();
    ultimoBarrido = ahora;

    const { episodios, estados } = await almacen.leer(async (tx) => ({
      episodios: await tx.episodios.listar(),
      estados: await tx.metricas.estados(),
    }));
    const previos = new Map(estados.map((e) => [`${e.episodioId}:${e.red}`, e]));
    let hechas = 0;
    for (const episodio of episodios) {
      if (soloEpisodio && episodio.id !== soloEpisodio) continue;
      for (const red of REDES) {
        if (senal?.aborted) return hechas;
        if (soloRed && red !== soloRed) continue;
        const publicador = publicadores[red];
        const publicacion = episodio.redes[red];
        if (!publicador.metricas) continue;
        if (publicacion.estado !== "publicado" || publicacion.idRemoto === null) continue;
        const antiguedad = Math.max(0, ahora - instante(fechaEfectiva(episodio, red)));
        if (!forzar && ahora < proximaLectura(previos.get(`${episodio.id}:${red}`), antiguedad)) {
          continue;
        }

        while (enviadas.length > 0 && (enviadas[0] ?? 0) <= ahora - MINUTO) enviadas.shift();
        if (enviadas.length >= maximo) {
          // Se retoma en el siguiente barrido, sin esperar a otro intervalo completo.
          ultimoBarrido = ahora - BARRIDO_MS + REANUDAR_MS;
          return hechas;
        }
        enviadas.push(ahora);
        hechas += 1;
        await leer(episodio.id, red, publicacion.idRemoto, publicador.metricas, senal);
      }
    }
    return hechas;
  }

  /** Ejecuta un barrido como el único en curso; el candado se suelta siempre al terminar. */
  function ejecutar(opciones: Parameters<typeof barrer>[0]): Promise<number> {
    const promesa = barrer(opciones).finally(() => {
      if (enCurso === promesa) enCurso = null;
    });
    enCurso = promesa;
    return promesa;
  }

  /** Devuelve cuántas lecturas hizo. En `desactivada` no hace nada. */
  async function recolectar(senal?: AbortSignal): Promise<number> {
    if (modo === "desactivada") return 0;
    if (enCurso !== null) return 0;
    const ahora = reloj.ahora().getTime();
    if (ahora - ultimoBarrido < BARRIDO_MS) return 0;
    return ejecutar({ forzar: false, ...(senal ? { senal } : {}) });
  }

  /**
   * Relectura inmediata pedida por el usuario: ignora los intervalos y el bloqueo de
   * `sin_permiso`, pero respeta el tope por minuto. Espera a que termine un barrido en curso.
   */
  async function actualizar(
    opciones: { red?: Red; episodioId?: string } = {},
    senal?: AbortSignal,
  ): Promise<ResultadoActualizarMetricas> {
    if (modo === "desactivada") return { lecturas: 0, modo };
    while (enCurso !== null) {
      senal?.throwIfAborted();
      await enCurso.catch(() => 0);
    }
    senal?.throwIfAborted();
    const lecturas = await ejecutar({
      forzar: true,
      ...(opciones.red ? { red: opciones.red } : {}),
      ...(opciones.episodioId ? { episodioId: opciones.episodioId } : {}),
      ...(senal ? { senal } : {}),
    });
    return { lecturas, modo };
  }

  async function leer(
    episodioId: string,
    red: Red,
    idRemoto: string,
    pedir: NonNullable<Publicadores[Red]["metricas"]>,
    senal?: AbortSignal,
  ): Promise<void> {
    const ts = reloj.ahora().toISOString();
    let estado: EstadoMetricasRed;
    let lectura: LecturaMetricas | null = null;
    try {
      const resultado = await pedir(idRemoto, senal);
      if (resultado.estado === "ok") {
        lectura = { episodioId, red, leidoEn: ts, metricas: resultado.metricas };
        estado = { episodioId, red, estado: "ok", mensaje: null, intentadoEn: ts };
      } else if (resultado.estado === "sin_permiso") {
        estado = {
          episodioId,
          red,
          estado: "sin_permiso",
          mensaje: limpiar(resultado.mensaje),
          intentadoEn: ts,
        };
      } else {
        estado = { episodioId, red, estado: "pendiente", mensaje: null, intentadoEn: ts };
      }
    } catch (error) {
      // Apagado a medias: no se anota como fallo.
      if (senal?.aborted) return;
      const mensaje = limpiar((error as Error).message);
      avisar(`No se pudieron leer las métricas de ${red}: ${mensaje}`);
      estado = { episodioId, red, estado: "error", mensaje, intentadoEn: ts };
    }
    try {
      await almacen.transaccion(async (tx) => {
        if (lectura) await tx.metricas.guardar(lectura);
        await tx.metricas.guardarEstado(estado);
      });
    } catch (error) {
      avisar(limpiar(`No se guardaron las métricas de ${red}: ${(error as Error).message}`));
    }
  }

  return { recolectar, actualizar };
}

export type RecolectorMetricas = ReturnType<typeof crearRecolectorMetricas>;

// ── Panel de Analytics ──────────────────────────────────────────────────────────────────────

const CAMPOS_SERIE = ["vistas", "meGusta", "comentarios", "compartidos"] as const;

/** Instante en que termina el día (CDMX, sin horario de verano) `AAAA-MM-DD`. */
const finDeDia = (dia: string) => Date.parse(`${sumarDias(dia, 1)}T00:00:00-06:00`);

/** Última lectura anterior a `corte` (`leidas` viene ordenada de la más antigua a la más reciente). */
function ultimaAntes(leidas: readonly LecturaMetricas[], corte: number): LecturaMetricas | null {
  let elegida: LecturaMetricas | null = null;
  for (const lectura of leidas) {
    if (instante(lectura.leidoEn) >= corte) break;
    elegida = lectura;
  }
  return elegida;
}

export interface EntradaPanel {
  episodios: readonly Episodio[];
  historial: readonly LecturaMetricas[];
  estados: readonly EstadoMetricasRed[];
  ahora: Date;
  dias: RangoDias;
}

/** Puntaje para elegir la mejor red: vistas si las hay; si no, interacciones. */
const puntaje = (m: Metricas) => m.vistas ?? interacciones(m);

export function calcularPanel({
  episodios,
  historial,
  estados,
  ahora,
  dias,
}: EntradaPanel): PanelMetricas {
  const hoy = diaCdmx(ahora);
  const diasDelRango = Array.from({ length: dias }, (_, i) => sumarDias(hoy, i - dias + 1));
  const inicio = finDeDia(sumarDias(hoy, -dias));
  const porClave = new Map<string, LecturaMetricas[]>();
  for (const lectura of historial) {
    const clave = `${lectura.episodioId}:${lectura.red}`;
    porClave.set(clave, [...(porClave.get(clave) ?? []), lectura]);
  }
  const estadoDe = new Map(estados.map((e) => [`${e.episodioId}:${e.red}`, e]));
  const ahoraMs = ahora.getTime();

  const redes: RedMetricas[] = REDES.map((red) => {
    const publicados = episodios.filter((e) => e.redes[red].estado === "publicado");
    const conLecturas = publicados.flatMap((e) => {
      const lista = porClave.get(`${e.id}:${red}`);
      return lista && lista.length > 0 ? [{ episodio: e, lista }] : [];
    });
    const leidas = conLecturas.map((l) => l.lista);
    const acumuladoDe = (listas: readonly (readonly LecturaMetricas[])[], corte: number) =>
      sumarMetricas(
        listas.flatMap((lista) => {
          const ultima = ultimaAntes(lista, corte);
          return ultima ? [ultima.metricas] : [];
        }),
      );
    // La ganancia del rango solo cuenta lo que se puede acotar: publicado dentro del rango (parte
    // de cero) o con una lectura anterior a su inicio. Una primera lectura tardía de algo antiguo
    // trae toda su vida acumulada y no es ganancia del rango.
    const medibles = conLecturas
      .filter(
        ({ episodio, lista }) =>
          instante(fechaEfectiva(episodio, red)) >= inicio ||
          instante((lista[0] as LecturaMetricas).leidoEn) < inicio,
      )
      .map((l) => l.lista);
    const excluidas = leidas.length - medibles.length;
    const total = acumuladoDe(leidas, ahoraMs + 1);
    const acumulado = (corte: number) => acumuladoDe(medibles, corte);
    const finalMedible = acumulado(ahoraMs + 1);
    const base = acumulado(inicio);
    const ganancia = Object.fromEntries(
      CAMPOS_METRICA.map((campo) => [
        campo,
        finalMedible[campo] === null ? null : finalMedible[campo] - (base[campo] ?? 0),
      ]),
    ) as Metricas;
    const serie: PuntoSerie[] = diasDelRango.map((dia) => {
      const suma = acumulado(Math.min(finDeDia(dia), ahoraMs + 1));
      return {
        dia,
        ...Object.fromEntries(CAMPOS_SERIE.map((c) => [c, suma[c] ?? 0])),
      } as PuntoSerie;
    });

    const propios = publicados.flatMap((e) => estadoDe.get(`${e.id}:${red}`) ?? []);
    const sinPermiso = propios.find((e) => e.estado === "sin_permiso");
    const conError = propios.find((e) => e.estado === "error");
    const base_ = {
      red,
      publicadas: publicados.length,
      medidas: leidas.length,
      excluidas,
      total,
      ganancia,
      serie,
    };
    if (leidas.length > 0) return { ...base_, estado: "ok", mensaje: null };
    if (sinPermiso) return { ...base_, estado: "sin_permiso", mensaje: sinPermiso.mensaje };
    if (conError) return { ...base_, estado: "error", mensaje: conError.mensaje };
    return { ...base_, estado: "sin_datos", mensaje: null };
  });

  const filas: FilaEpisodioMetricas[] = episodios.flatMap((episodio) => {
    const publicadas = REDES.filter((red) => episodio.redes[red].estado === "publicado");
    if (publicadas.length === 0) return [];
    const celdas: RedDeEpisodio[] = publicadas.map((red) => {
      const lista = porClave.get(`${episodio.id}:${red}`);
      const ultima = lista?.at(-1) ?? null;
      const estado = estadoDe.get(`${episodio.id}:${red}`);
      return {
        red,
        estado: ultima ? "ok" : (estado?.estado ?? "sin_datos"),
        mensaje: ultima ? null : (estado?.mensaje ?? null),
        leidoEn: ultima?.leidoEn ?? null,
        metricas: ultima?.metricas ?? null,
      };
    });
    const medidas = celdas.filter((c) => c.metricas !== null);
    const mejor = medidas.toSorted(
      (a, b) => puntaje(b.metricas as Metricas) - puntaje(a.metricas as Metricas),
    )[0];
    return [
      {
        episodioId: episodio.id,
        numero: episodio.numero,
        redes: celdas,
        // Con una sola red medida no hay con qué compararla.
        mejorRed: medidas.length >= 2 && mejor ? mejor.red : null,
      },
    ];
  });

  return {
    dias,
    desde: diasDelRango[0] ?? hoy,
    hasta: hoy,
    redes,
    episodios: filas.toSorted((a, b) => b.numero - a.numero),
  };
}

// ── Mejores horas ───────────────────────────────────────────────────────────────────────────

export interface EntradaMejoresHoras {
  episodios: readonly Episodio[];
  historial: readonly LecturaMetricas[];
  /** Franjas de Zernio por red (UTC); `null` o ausente si no se consultaron. */
  zernio?: Partial<Record<Red, readonly FranjaRemota[] | null>>;
}

/** Cuántas publicaciones medidas tiene cada red (para decidir si vale la pena preguntar a Zernio). */
export function publicacionesMedidas(
  episodios: readonly Episodio[],
  historial: readonly LecturaMetricas[],
  red: Red,
): number {
  const conLectura = new Set(historial.filter((l) => l.red === red).map((l) => l.episodioId));
  return episodios.filter((e) => e.redes[red].estado === "publicado" && conLectura.has(e.id))
    .length;
}

export function calcularMejoresHoras({
  episodios,
  historial,
  zernio = {},
}: EntradaMejoresHoras): MejoresHorasRed[] {
  return REDES.map((red) => {
    const ultimas = new Map<string, LecturaMetricas>();
    for (const lectura of historial)
      if (lectura.red === red) ultimas.set(lectura.episodioId, lectura);
    const medidas = episodios.filter(
      (e) => e.redes[red].estado === "publicado" && ultimas.has(e.id),
    );
    const vacia: MejoresHorasRed = {
      red,
      medidas: medidas.length,
      minimo: MINIMO_PUBLICACIONES_MEDIDAS,
      estado: "insuficiente",
      propias: [],
      zernio: null,
      coinciden: false,
    };
    if (medidas.length < MINIMO_PUBLICACIONES_MEDIDAS) return vacia;

    const grupos = new Map<string, { dia: number; hora: number; suma: number; n: number }>();
    for (const episodio of medidas) {
      const { dia, hora } = diaYHoraLocal(new Date(instante(fechaEfectiva(episodio, red))));
      const clave = `${dia}:${hora}`;
      const grupo = grupos.get(clave) ?? { dia, hora, suma: 0, n: 0 };
      grupo.suma += interacciones((ultimas.get(episodio.id) as LecturaMetricas).metricas);
      grupo.n += 1;
      grupos.set(clave, grupo);
    }
    const propias = mejoresFranjas(
      [...grupos.values()].map((g) => ({
        dia: g.dia,
        hora: g.hora,
        promedio: g.suma / g.n,
        publicaciones: g.n,
      })),
    );

    const remotas = zernio[red];
    const deZernio: Franja[] | null = remotas
      ? mejoresFranjas(
          agruparFranjas(
            remotas.map((f) => ({
              ...franjaUtcALocal(f.dia, f.hora),
              promedio: f.promedio,
              publicaciones: f.publicaciones,
            })),
          ),
        )
      : null;
    const coinciden =
      deZernio?.some((z) => propias.some((p) => p.dia === z.dia && p.hora === z.hora)) ?? false;
    return { ...vacia, estado: "suficiente", propias, zernio: deZernio, coinciden };
  });
}

export interface DependenciasCasosMetricas {
  modo: ModoPublicacion;
  almacen: Almacen;
  publicadores: Publicadores;
  reloj: Reloj;
  /** El mismo del trabajador; si falta, se crea uno propio (solo para pruebas). */
  recolector?: RecolectorMetricas;
}

export function crearCasosMetricas(deps: DependenciasCasosMetricas) {
  const { modo, almacen, publicadores, reloj } = deps;
  const recolector =
    deps.recolector ?? crearRecolectorMetricas({ modo, almacen, publicadores, reloj, entorno: {} });
  /** Guarda la promesa: dos solicitudes a la vez comparten la misma consulta. */
  const cache = new Map<Red, { hasta: number; franjas: Promise<readonly FranjaRemota[] | null> }>();

  function franjasDeZernio(red: Red): Promise<readonly FranjaRemota[] | null> {
    const ahora = reloj.ahora().getTime();
    const guardada = cache.get(red);
    if (guardada && ahora < guardada.hasta) return guardada.franjas;
    const pedir = publicadores[red].mejoresHoras;
    const franjas =
      pedir && modo === "real"
        ? pedir.call(publicadores[red], AbortSignal.timeout(30_000)).catch(() => null)
        : Promise.resolve(null);
    // Es un contraste opcional: si falla, solo se muestran los datos propios.
    cache.set(red, { hasta: ahora + CACHE_ZERNIO_MS, franjas });
    return franjas;
  }

  return {
    /** Fuerza la relectura de métricas y descarta las mejores horas guardadas. */
    async actualizar(
      opciones: { red?: Red; episodioId?: string } = {},
      senal?: AbortSignal,
    ): Promise<ResultadoActualizarMetricas> {
      if (opciones.red) cache.delete(opciones.red);
      else cache.clear();
      return recolector.actualizar(opciones, senal);
    },

    async panel(dias: RangoDias): Promise<PanelMetricas> {
      const { episodios, historial, estados } = await almacen.leer(async (tx) => ({
        episodios: await tx.episodios.listar(),
        historial: await tx.metricas.historial(),
        estados: await tx.metricas.estados(),
      }));
      return calcularPanel({ episodios, historial, estados, ahora: reloj.ahora(), dias });
    },

    async mejoresHoras(): Promise<MejoresHorasRed[]> {
      const { episodios, historial } = await almacen.leer(async (tx) => ({
        episodios: await tx.episodios.listar(),
        historial: await tx.metricas.historial(),
      }));
      const zernio: Partial<Record<Red, readonly FranjaRemota[] | null>> = {};
      for (const red of REDES) {
        // Sin datos propios suficientes no se recomienda nada: no se gasta una consulta.
        if (publicacionesMedidas(episodios, historial, red) >= MINIMO_PUBLICACIONES_MEDIDAS) {
          zernio[red] = await franjasDeZernio(red);
        }
      }
      return calcularMejoresHoras({ episodios, historial, zernio });
    },
  };
}

export type CasosMetricas = ReturnType<typeof crearCasosMetricas>;
