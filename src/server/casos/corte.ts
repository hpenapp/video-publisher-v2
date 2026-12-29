/** Corte definitivo, opt-in y reversible (plan §5.5). No toca `content-creator` ni la app v1. */
import { createHash } from "node:crypto";
import { constants } from "node:fs";
import { copyFile, mkdir, readFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { ErrorDominio } from "../dominio/errores.ts";
import { type Almacen, leerModo, type ModoOperacion } from "../puertos/almacen.ts";
import type { Reloj } from "../puertos/reloj.ts";
import { leerOrigen, type OrigenV1, planear, rutasV1 } from "./importar-v1.ts";
import { carpetasProtegidas, exigirFuera } from "./rutas-protegidas.ts";

export const PALABRA_CORTE = "CORTE-DEFINITIVO";
export const PUERTO_V1 = 8787;

/** Ante la duda (sin respuesta u otro error) se considera que v1 sigue abierta. */
export function puertoEscuchando(puerto: number): Promise<boolean> {
  return new Promise((resolver) => {
    const socket = net.connect({ host: "127.0.0.1", port: puerto });
    const terminar = (escuchando: boolean) => {
      socket.destroy();
      resolver(escuchando);
    };
    socket.setTimeout(2000, () => terminar(true));
    socket.once("connect", () => terminar(true));
    socket.once("error", (error: NodeJS.ErrnoException) => terminar(error.code !== "ECONNREFUSED"));
  });
}

export interface DependenciasCorte {
  almacen: Almacen;
  raizContenido: string;
  dirRespaldos: string;
  v1Escuchando: () => Promise<boolean>;
  reloj: Reloj;
}

export interface Requisito {
  clave: "v1_cerrada" | "importacion_al_dia" | "sin_trabajos_abiertos";
  cumplido: boolean;
  texto: string;
}

export interface InformeCorte {
  modo: ModoOperacion;
  listo: boolean;
  requisitos: Requisito[];
}

async function evaluar({ almacen, raizContenido, v1Escuchando }: DependenciasCorte) {
  const activa = await v1Escuchando();
  let origen: OrigenV1 | null = null;
  let problema = "";
  try {
    origen = await leerOrigen(raizContenido);
  } catch (error) {
    if (!(error instanceof ErrorDominio)) throw error;
    problema = error.message;
  }
  const { plan, abiertos, modo } = await almacen.leer(async (tx) => ({
    plan: origen && (await planear(origen, tx)),
    abiertos: (await tx.trabajos.abiertos()).length,
    modo: await leerModo(tx),
  }));

  const novedades = plan
    ? plan.nuevos.length + plan.actualizados.length + plan.eventosNuevos.length
    : 0;
  const alDia = plan !== null && novedades === 0 && plan.conflictos.length === 0;
  let importacion = `No se puede leer v1: ${problema}`;
  if (plan) {
    importacion = alDia
      ? "La importación está al día y sin conflictos."
      : `Falta importar: ${novedades} novedades y ${plan.conflictos.length} conflictos.`;
  }
  const requisitos: Requisito[] = [
    {
      clave: "v1_cerrada",
      cumplido: !activa,
      texto: activa
        ? `La app v1 sigue abierta en 127.0.0.1:${PUERTO_V1}: ciérrala.`
        : `La app v1 no escucha en 127.0.0.1:${PUERTO_V1}.`,
    },
    { clave: "importacion_al_dia", cumplido: alDia, texto: importacion },
    {
      clave: "sin_trabajos_abiertos",
      cumplido: abiertos === 0,
      texto: abiertos === 0 ? "No hay subidas abiertas." : `Hay ${abiertos} subidas abiertas.`,
    },
  ];
  const informe: InformeCorte = {
    modo,
    listo: requisitos.every((r) => r.cumplido),
    requisitos,
  };
  return { informe, origen };
}

/** No escribe nada. */
export async function informeCorte(deps: DependenciasCorte): Promise<InformeCorte> {
  return (await evaluar(deps)).informe;
}

async function copiarVerificado(origen: string, destino: string, esperado: string) {
  await copyFile(origen, destino, constants.COPYFILE_EXCL);
  const copiado = createHash("sha256")
    .update(await readFile(destino))
    .digest("hex");
  if (copiado !== esperado) {
    throw new ErrorDominio("bloqueado", `La copia de «${origen}» no coincide: v1 cambió.`);
  }
}

export async function confirmarCorte(
  deps: DependenciasCorte,
  palabra: string,
): Promise<{ carpeta: string; base: string | null; archivos: string[] }> {
  if (palabra !== PALABRA_CORTE) {
    throw new ErrorDominio(
      "datos_invalidos",
      `Para confirmar escribe exactamente ${PALABRA_CORTE}.`,
    );
  }
  const { informe, origen } = await evaluar(deps);
  if (informe.modo === "independiente") {
    throw new ErrorDominio("bloqueado", "El corte ya está hecho.");
  }
  if (!informe.listo || !origen) {
    const faltan = informe.requisitos.filter((r) => !r.cumplido).map((r) => r.texto);
    throw new ErrorDominio("bloqueado", `No se puede cortar:\n- ${faltan.join("\n- ")}`, informe);
  }

  const ahora = deps.reloj.ahora().toISOString();
  const carpeta = path.join(deps.dirRespaldos, `corte-${ahora.replaceAll(":", "-")}`);
  const protegidas = carpetasProtegidas(deps.raizContenido);
  await exigirFuera(deps.dirRespaldos, protegidas);
  await exigirFuera(carpeta, protegidas);
  await mkdir(deps.dirRespaldos, { recursive: true });
  await mkdir(carpeta);

  const rutas = rutasV1(deps.raizContenido);
  const archivos = ["cola.json"];
  await copiarVerificado(rutas.cola, path.join(carpeta, "cola.json"), origen.sha256.cola);
  if (origen.sha256.bitacora !== null) {
    const destino = path.join(carpeta, "bitacora.jsonl");
    await copiarVerificado(rutas.bitacora, destino, origen.sha256.bitacora);
    archivos.push("bitacora.jsonl");
  }
  const base = await deps.almacen.respaldar("corte");

  await deps.almacen.transaccion(async (tx) => {
    if ((await tx.trabajos.abiertos()).length > 0) {
      throw new ErrorDominio("bloqueado", "Apareció una subida abierta: no se hizo el corte.");
    }
    await tx.ajustes.guardar("modo", "independiente");
    await tx.bitacora.agregar({
      ts: ahora,
      evento: "corte",
      origen: "v2",
      datos: { respaldo: path.basename(carpeta), sha256: origen.sha256 },
    });
  });
  return { carpeta, base, archivos };
}

/** Vuelve a «convivencia». `false` si ya lo estaba. */
export async function revertirCorte(deps: Pick<DependenciasCorte, "almacen" | "reloj">) {
  if ((await deps.almacen.leer(leerModo)) === "convivencia") return false;
  await deps.almacen.transaccion(async (tx) => {
    await tx.ajustes.guardar("modo", "convivencia");
    await tx.bitacora.agregar({
      ts: deps.reloj.ahora().toISOString(),
      evento: "corte-revertido",
      origen: "v2",
      datos: {},
    });
  });
  return true;
}
