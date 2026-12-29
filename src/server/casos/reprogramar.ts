/** Reprogramación en bloque con vista previa (plan §6). */
import { createHash } from "node:crypto";
import type { CuerpoReprogramar, CuerpoReprogramarSimular } from "../../compartido/esquemas.ts";
import { editar, redesEnPlataforma } from "../../compartido/estados.ts";
import { esFechaHora, instante, sumarDias } from "../../compartido/fechas.ts";
import { NOMBRES_RED, REDES, type Red } from "../../compartido/redes.ts";
import { type Episodio, ErrorDominio } from "../../compartido/tipos.ts";
import { jsonCanonico } from "../dominio/huella.ts";
import type { Almacen, Tx } from "../puertos/almacen.ts";
import type { Reloj } from "../puertos/reloj.ts";

const MAXIMO_DIAS = 36_500;

export interface CambioFecha {
  id: string;
  antes: string;
  despues: string;
  /** Tenía una aprobación que se perderá. */
  invalida: boolean;
}

export interface Omitido {
  id: string;
  motivo: string;
}

export interface PlanReprogramacion {
  cambios: CambioFecha[];
  omitidos: Omitido[];
  /** Resumen de lo que se haría; al aplicar debe coincidir. */
  plan: string;
}

interface Movimiento {
  episodio: Episodio;
  fechaHora: string;
  /** Solo las redes cuya fecha propia cambia. */
  redes: Partial<Record<Red, { fechaHora: string | null }>>;
}

function fueraDeRango(): ErrorDominio {
  return new ErrorDominio("datos_invalidos", "El desplazamiento da fechas fuera de rango.");
}

function mover(fechaHora: string, dias: number): string {
  if (Math.abs(dias) > MAXIMO_DIAS) throw fueraDeRango();
  const nueva = `${sumarDias(fechaHora.slice(0, 10), dias)}${fechaHora.slice(10)}`;
  if (!esFechaHora(nueva)) throw fueraDeRango();
  return nueva;
}

function movimiento(
  episodio: Episodio,
  peticion: CuerpoReprogramarSimular,
  posicion: number,
): Movimiento {
  const redes: Movimiento["redes"] = {};
  if (peticion.modo === "desplazar") {
    for (const red of REDES) {
      const propia = episodio.redes[red].fechaHora;
      const nueva = propia === null ? null : mover(propia, peticion.dias);
      if (nueva !== propia) redes[red] = { fechaHora: nueva };
    }
    return { episodio, fechaHora: mover(episodio.fechaHora, peticion.dias), redes };
  }
  // En secuencia las redes vuelven a heredar la fecha del episodio.
  for (const red of REDES) {
    if (episodio.redes[red].fechaHora !== null) redes[red] = { fechaHora: null };
  }
  const base = `${peticion.inicio}T${peticion.hora}:00-06:00`;
  return { episodio, fechaHora: mover(base, posicion * peticion.cadaDias), redes };
}

function exigirFuturas(movimientos: readonly Movimiento[], ahora: Date): void {
  const pasados = movimientos.filter((m) =>
    [m.fechaHora, ...Object.values(m.redes).map((r) => r.fechaHora)].some(
      (fecha) => fecha !== null && instante(fecha) <= ahora.getTime(),
    ),
  );
  if (pasados.length > 0) {
    const ids = pasados.map((m) => m.episodio.id);
    throw new ErrorDominio(
      "datos_invalidos",
      `No se reprogramó nada: quedarían en el pasado ${ids.join(", ")}.`,
      { ids },
    );
  }
}

async function calcular(tx: Tx, peticion: CuerpoReprogramarSimular, ahora: Date) {
  if (new Set(peticion.ids).size < peticion.ids.length) {
    throw new ErrorDominio("datos_invalidos", "Hay episodios repetidos.");
  }
  const abiertos = new Set((await tx.trabajos.abiertos()).map((t) => t.episodioId));
  const movimientos: Movimiento[] = [];
  const omitidos: Omitido[] = [];
  // En «secuencia», los omitidos por bloqueo no ocupan hueco.
  let posicion = 0;
  for (const id of peticion.ids) {
    const episodio = await tx.episodios.obtener(id);
    if (!episodio) throw new ErrorDominio("no_encontrado", `No existe ${id}.`);
    const enUso = redesEnPlataforma(episodio);
    if (enUso.length > 0 || abiertos.has(id)) {
      const motivo =
        enUso.length > 0
          ? `Ya hay algo en: ${enUso.map((red) => NOMBRES_RED[red]).join(", ")}.`
          : "Tiene subidas abiertas o por revisar.";
      omitidos.push({ id, motivo });
      continue;
    }
    const nuevo = movimiento(episodio, peticion, posicion);
    posicion += 1;
    if (nuevo.fechaHora === episodio.fechaHora && Object.keys(nuevo.redes).length === 0) {
      omitidos.push({ id, motivo: "Ya tiene esa fecha." });
      continue;
    }
    movimientos.push(nuevo);
  }
  exigirFuturas(movimientos, ahora);

  const cambios: CambioFecha[] = movimientos.map(({ episodio, fechaHora }) => ({
    id: episodio.id,
    antes: episodio.fechaHora,
    despues: fechaHora,
    invalida: episodio.aprobacion !== null,
  }));
  const plan = createHash("sha256")
    .update(
      jsonCanonico({
        cambios: movimientos.map((m) => ({
          id: m.episodio.id,
          version: m.episodio.version,
          fechaHora: m.fechaHora,
          redes: m.redes,
        })),
        omitidos: omitidos.map((o) => `${o.id}:${o.motivo}`),
      }),
    )
    .digest("hex");
  return { movimientos, resultado: { cambios, omitidos, plan } };
}

export function crearCasosReprogramar({ almacen, reloj }: { almacen: Almacen; reloj: Reloj }) {
  return {
    async simular(peticion: CuerpoReprogramarSimular): Promise<PlanReprogramacion> {
      return almacen.leer(async (tx) => (await calcular(tx, peticion, reloj.ahora())).resultado);
    },

    /** Todo o nada, en una sola transacción. */
    async aplicar(peticion: CuerpoReprogramar, actor: string): Promise<PlanReprogramacion> {
      return almacen.transaccion(async (tx) => {
        const { movimientos, resultado } = await calcular(tx, peticion, reloj.ahora());
        if (resultado.plan !== peticion.plan) {
          throw new ErrorDominio("plan_obsoleto", "Los datos cambiaron; vuelve a revisar el plan.");
        }
        for (const [indice, { episodio, fechaHora, redes }] of movimientos.entries()) {
          const nuevo = editar(
            episodio,
            { version: episodio.version, fechaHora, redes },
            { trabajosAbiertos: [] },
          );
          if (nuevo instanceof ErrorDominio) throw nuevo;
          await tx.episodios.actualizar(nuevo, episodio.version);
          await tx.bitacora.agregar({
            ts: reloj.ahora().toISOString(),
            evento: "reprogramacion",
            origen: "v2",
            actor,
            episodioId: episodio.id,
            datos: resultado.cambios[indice],
          });
        }
        return resultado;
      });
    },
  };
}

export type CasosReprogramar = ReturnType<typeof crearCasosReprogramar>;
