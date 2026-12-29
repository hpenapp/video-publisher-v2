/**
 * Importación desde v1 con comparación a tres bandas (plan §5.4). Solo lee `CONTENT_CREATOR_ROOT`.
 * La lectura del disco (`leerOrigen`) va separada de `planear` porque dentro de una transacción
 * no se toca el disco.
 */
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as esperar } from "node:timers/promises";
import { z } from "zod";
import { esquemaFechaHora, esquemaIdEpisodio } from "../../compartido/esquemas.ts";
import { enPlataforma } from "../../compartido/estados.ts";
import { NOMBRES_RED, REDES, type Red } from "../../compartido/redes.ts";
import type { Episodio, Publicacion } from "../../compartido/tipos.ts";
import { ErrorDominio } from "../dominio/errores.ts";
import { jsonCanonico } from "../dominio/huella.ts";
import type { Almacen, EventoNuevo, Tx } from "../puertos/almacen.ts";
import { esRutaDeMedio } from "../puertos/medios.ts";
import type { Reloj } from "../puertos/reloj.ts";

const INTENTOS = 3;
const PAUSA_MS = 200;

const cadena = z.string().refine((v) => v.isWellFormed(), "Hay caracteres Unicode rotos.");
const nulable = cadena
  .nullable()
  .optional()
  .transform((v) => v ?? null);
/** Solo se conservan enlaces http(s): lo demás no debe llegar a un href. */
const ENLACE_WEB = /^https?:\/\//;
const rutaMedio = cadena.refine(esRutaDeMedio, "No es una ruta de medio permitida.");

const publicacionV1 = z.object({
  titulo: nulable,
  texto: cadena,
  hashtags: z.array(cadena),
  estado: z.enum(["borrador", "aprobado", "programado", "publicado", "error"]),
  idempotencyKey: cadena.min(1),
  idRemoto: nulable,
  url: nulable.transform((v) => (v !== null && ENLACE_WEB.test(v) ? v : null)),
  ultimoError: nulable,
  nota: nulable,
});

const itemV1 = z.object({
  id: esquemaIdEpisodio,
  episodio: z.int().positive(),
  video: rutaMedio,
  videoSha256: z.string().regex(/^[0-9a-f]{64}$/),
  portada: z.object({ archivo: rutaMedio.nullable() }).nullable(),
  fechaHora: esquemaFechaHora,
  madeForKids: z.boolean(),
  aiDisclosure: z.boolean(),
  aprobacion: z
    .object({ por: nulable, fecha: nulable, huella: nulable, textoDelSi: nulable })
    .nullable()
    .optional(),
  redes: z.object({
    youtube: publicacionV1,
    tiktok: publicacionV1,
    instagram: publicacionV1,
    facebook: publicacionV1,
  }),
});

const colaV1 = z.object({ version: z.literal(1), items: z.array(itemV1) });

function aEpisodio(item: z.infer<typeof itemV1>): Episodio {
  const { por, fecha, huella, textoDelSi } = item.aprobacion ?? {};
  return {
    id: item.id,
    numero: item.episodio,
    version: 1,
    video: item.video,
    videoSha256: item.videoSha256,
    portada: item.portada?.archivo ?? null,
    fechaHora: item.fechaHora,
    madeForKids: item.madeForKids,
    aiDisclosure: item.aiDisclosure,
    aprobacion: por && fecha && huella && textoDelSi ? { por, fecha, huella, textoDelSi } : null,
    redes: Object.fromEntries(
      REDES.map((red) => {
        const p = item.redes[red];
        const publicacion: Publicacion = {
          ...p,
          red,
          titulo: red === "youtube" ? p.titulo : null,
          fechaHora: null,
          ciclo: 1,
        };
        return [red, publicacion];
      }),
    ) as Record<Red, Publicacion>,
  };
}

export interface OrigenV1 {
  episodios: Episodio[];
  eventos: EventoNuevo[];
  avisos: string[];
  /** SHA-256 de los archivos leídos; los usa el corte para verificar sus copias. */
  sha256: { cola: string; bitacora: string | null };
}

export function rutasV1(raiz: string): { cola: string; bitacora: string } {
  const publicacion = path.join(raiz, "projects", "publicacion");
  return {
    cola: path.join(publicacion, "cola.json"),
    bitacora: path.join(publicacion, "bitacora.jsonl"),
  };
}

const sha256 = (contenido: string | Buffer) => createHash("sha256").update(contenido).digest("hex");

/** Reintenta si v1 lo está escribiendo y el JSON llega a medias. */
async function leerCola(archivo: string) {
  for (let intento = 1; ; intento += 1) {
    const bytes = await readFile(archivo).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      throw new ErrorDominio("no_encontrado", `No existe «${archivo}».`);
    });
    try {
      return { bytes, json: JSON.parse(bytes.toString("utf8").replace(/^﻿/, "")) as unknown };
    } catch (error) {
      if (intento >= INTENTOS) {
        throw new ErrorDominio("datos_invalidos", "cola.json no es JSON válido.", String(error));
      }
      await esperar(PAUSA_MS);
    }
  }
}

function leerEpisodios(json: unknown): Episodio[] {
  const leido = colaV1.safeParse(json);
  if (!leido.success) {
    const problemas = leido.error.issues.map((p) => `${p.path.join(".")}: ${p.message}`);
    throw new ErrorDominio(
      "datos_invalidos",
      `cola.json no tiene el formato esperado:\n- ${problemas.slice(0, 10).join("\n- ")}`,
      problemas,
    );
  }
  const episodios = leido.data.items.map(aEpisodio);
  for (const campo of ["id", "numero"] as const) {
    if (new Set(episodios.map((e) => e[campo])).size < episodios.length) {
      throw new ErrorDominio("datos_invalidos", `cola.json repite «${campo}» entre ítems.`);
    }
  }
  return episodios;
}

const lineaV1 = z.looseObject({
  ts: z.string(),
  evento: z.string(),
  id: z.string().optional().catch(undefined),
  red: z.enum(REDES).optional().catch(undefined),
});

function leerEventos(contenido: string): { eventos: EventoNuevo[]; avisos: string[] } {
  const eventos: EventoNuevo[] = [];
  const avisos: string[] = [];
  const repeticiones = new Map<string, number>();
  const lineas = contenido.split("\n");
  for (const [indice, cruda] of lineas.entries()) {
    const linea = cruda.replace(/\r$/, "");
    if (!linea.trim()) continue;
    let json: unknown;
    try {
      json = JSON.parse(linea);
    } catch {
      avisos.push(
        indice === lineas.length - 1
          ? "La última línea de la bitácora de v1 está incompleta: se omite."
          : `Línea ${indice + 1} de la bitácora de v1 ilegible: se omite.`,
      );
      continue;
    }
    const leida = lineaV1.safeParse(json);
    if (!leida.success) {
      avisos.push(`Línea ${indice + 1} de la bitácora de v1 sin «ts» o «evento»: se omite.`);
      continue;
    }
    const resumen = sha256(linea);
    const veces = (repeticiones.get(resumen) ?? 0) + 1;
    repeticiones.set(resumen, veces);
    eventos.push({
      ts: leida.data.ts,
      evento: leida.data.evento,
      origen: "v1",
      claveOrigen: `${resumen}:${veces}`,
      episodioId: leida.data.id ?? null,
      red: leida.data.red ?? null,
      datos: json,
    });
  }
  return { eventos, avisos };
}

export async function leerOrigen(raiz: string): Promise<OrigenV1> {
  const rutas = rutasV1(raiz);
  const cola = await leerCola(rutas.cola);
  const episodios = leerEpisodios(cola.json);
  const bitacora = await readFile(rutas.bitacora).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return null;
    throw error;
  });
  return {
    episodios,
    ...leerEventos(bitacora?.toString("utf8") ?? ""),
    sha256: { cola: sha256(cola.bytes), bitacora: bitacora && sha256(bitacora) },
  };
}

// Unidades de comparación. La misma proyección sirve para v1 y v2.

function contenidoDe(episodio: Episodio) {
  const { numero, video, videoSha256, portada, fechaHora, madeForKids, aiDisclosure } = episodio;
  const { aprobacion } = episodio;
  return {
    numero,
    video,
    videoSha256,
    portada,
    fechaHora,
    madeForKids,
    aiDisclosure,
    aprobacion: aprobacion && { ...aprobacion },
    redes: Object.fromEntries(
      REDES.map((red) => {
        const p = episodio.redes[red];
        return [
          red,
          { titulo: p.titulo, texto: p.texto, hashtags: p.hashtags, fechaHora: p.fechaHora },
        ];
      }),
    ),
  };
}

function estadoDe(p: Publicacion) {
  const { estado, idRemoto, url, ultimoError, nota, idempotencyKey } = p;
  return { estado, idRemoto, url, ultimoError, nota, idempotencyKey };
}

const digestDe = (valor: unknown) => sha256(jsonCanonico(valor));

function conContenido(destino: Episodio, v1: Episodio): Episodio {
  const { redes, ...campos } = contenidoDe(v1);
  return {
    ...destino,
    ...campos,
    redes: Object.fromEntries(
      REDES.map((red) => [red, { ...destino.redes[red], ...redes[red] }]),
    ) as Record<Red, Publicacion>,
  };
}

export interface CambioImportacion {
  episodioId: string;
  /** Sin red: el contenido del episodio. */
  red?: Red;
}

export interface ConflictoImportacion extends CambioImportacion {
  motivo: string;
}

export interface PlanImportacion {
  /** Identifica este plan; si al aplicarlo ya no coincide, se rechaza. */
  digest: string;
  nuevos: string[];
  actualizados: CambioImportacion[];
  sinCambios: string[];
  conflictos: ConflictoImportacion[];
  avisos: string[];
  eventosNuevos: EventoNuevo[];
  origen: OrigenV1;
  escrituras: {
    insertar: Episodio[];
    actualizar: Episodio[];
    bases: [unidad: string, digest: string][];
  };
}

export async function planear(origen: OrigenV1, tx: Tx): Promise<PlanImportacion> {
  const actuales = new Map((await tx.episodios.listar()).map((e) => [e.id, e]));
  const bases = await tx.importacion.base();
  const abiertos = await tx.trabajos.abiertos();
  const claves = await tx.bitacora.clavesOrigen();
  const numeros = new Map([...actuales.values()].map((e) => [e.numero, e.id]));

  const nuevos: string[] = [];
  const actualizados: CambioImportacion[] = [];
  const sinCambios: string[] = [];
  const conflictos: ConflictoImportacion[] = [];
  const avisos = [...origen.avisos];
  const eventosNuevos = origen.eventos.filter((e) => !claves.has(e.claveOrigen as string));
  const escrituras: PlanImportacion["escrituras"] = { insertar: [], actualizar: [], bases: [] };

  // Primero los que ya existen: al renumerarse liberan números que un episodio nuevo puede usar.
  const enOrden = origen.episodios.toSorted(
    (a, b) => Number(actuales.has(b.id)) - Number(actuales.has(a.id)),
  );
  for (const v1 of enOrden) {
    const { id } = v1;
    const v2 = actuales.get(id);
    const duenio = numeros.get(v1.numero);
    const numeroOcupado = duenio !== undefined && duenio !== id;
    const choque = `El número ${v1.numero} ya lo usa ${duenio} en v2.`;

    if (!v2) {
      if (numeroOcupado) {
        conflictos.push({ episodioId: id, motivo: choque });
        continue;
      }
      numeros.set(v1.numero, id);
      nuevos.push(id);
      escrituras.insertar.push(v1);
      escrituras.bases.push([`ep:${id}:contenido`, digestDe(contenidoDe(v1))]);
      for (const red of REDES) {
        escrituras.bases.push([`ep:${id}:${red}`, digestDe(estadoDe(v1.redes[red]))]);
      }
      continue;
    }

    let resultado = v2;
    let tocado = false;
    let chocan = false;
    let contenidoEnConflicto = false;
    const trabajos = abiertos.filter((t) => t.episodioId === id);

    /** Tabla de §5.4 para una unidad. */
    const comparar = (unidad: string, deV1: unknown, deV2: unknown, red?: Red) => {
      const nuevo = digestDe(deV1);
      const base = bases.get(unidad);
      if (nuevo === base) return;
      const actual = digestDe(deV2);
      if (nuevo === actual) {
        escrituras.bases.push([unidad, nuevo]);
        return;
      }
      const donde: CambioImportacion = red ? { episodioId: id, red } : { episodioId: id };
      const nombre = red ? NOMBRES_RED[red] : "el contenido";
      const conflicto = (motivo: string) => {
        chocan = true;
        if (!red) contenidoEnConflicto = true;
        conflictos.push({ ...donde, motivo });
      };
      // v1 la tiene en la plataforma y v2 no: gana v1, para no subir dos veces.
      const protege =
        red !== undefined && enPlataforma(v1.redes[red]) && !enPlataforma(v2.redes[red]);

      if (trabajos.some((t) => red === undefined || t.red === red)) {
        return conflicto(`v1 cambió ${nombre}, pero en v2 hay una subida abierta.`);
      }
      if (actual !== base && !protege) {
        return conflicto(`v1 y v2 cambiaron ${nombre} de forma distinta; se conserva v2.`);
      }
      if (red === undefined) {
        if (numeroOcupado) return conflicto(choque);
        resultado = conContenido(resultado, v1);
        numeros.delete(v2.numero);
        numeros.set(v1.numero, id);
      } else {
        // «aprobado» no tiene sentido si la aprobación de v1 no entró.
        if (contenidoEnConflicto && !protege && v1.redes[red].estado === "aprobado") {
          return conflicto(`v1 aprobó ${nombre}, pero el contenido está en conflicto.`);
        }
        const publicacion = { ...resultado.redes[red], ...estadoDe(v1.redes[red]) };
        resultado = { ...resultado, redes: { ...resultado.redes, [red]: publicacion } };
      }
      tocado = true;
      actualizados.push(donde);
      escrituras.bases.push([unidad, nuevo]);
    };

    comparar(`ep:${id}:contenido`, contenidoDe(v1), contenidoDe(v2));
    for (const red of REDES) {
      comparar(`ep:${id}:${red}`, estadoDe(v1.redes[red]), estadoDe(v2.redes[red]), red);
    }
    if (tocado) escrituras.actualizar.push(resultado);
    else if (!chocan) sinCambios.push(id);
  }

  const enV1 = new Set(origen.episodios.map((e) => e.id));
  for (const id of actuales.keys()) {
    if (!enV1.has(id) && bases.has(`ep:${id}:contenido`)) {
      avisos.push(`${id} ya no está en v1; en v2 se conserva.`);
    }
  }

  const digest = digestDe({
    cola: origen.sha256.cola,
    nuevos,
    actualizados: actualizados.map((c) => `${c.episodioId}:${c.red ?? ""}`),
    conflictos: conflictos.map((c) => `${c.episodioId}:${c.red ?? ""}`),
    eventos: eventosNuevos.map((e) => e.claveOrigen ?? ""),
    versiones: escrituras.actualizar.map((e) => `${e.id}:${e.version}`),
  });
  return {
    digest,
    nuevos,
    actualizados,
    sinCambios,
    conflictos,
    avisos,
    eventosNuevos,
    origen,
    escrituras,
  };
}

export function hayEscrituras(plan: PlanImportacion): boolean {
  const { insertar, actualizar, bases } = plan.escrituras;
  return insertar.length + actualizar.length + bases.length + plan.eventosNuevos.length > 0;
}

/** Vuelve a planear dentro de la transacción; si algo cambió, no escribe nada. */
export async function aplicar(
  plan: PlanImportacion,
  almacen: Almacen,
  reloj: Reloj,
): Promise<PlanImportacion> {
  return almacen.transaccion(async (tx) => {
    const vigente = await planear(plan.origen, tx);
    if (vigente.digest !== plan.digest) {
      throw new ErrorDominio("plan_obsoleto", "Los datos cambiaron; vuelve a revisar el plan.");
    }
    if (!hayEscrituras(vigente)) return vigente;
    const { insertar, actualizar, bases } = vigente.escrituras;
    // Las actualizaciones van antes: liberan los números que ocupan los nuevos.
    for (const episodio of actualizar) await tx.episodios.actualizar(episodio, episodio.version);
    for (const episodio of insertar) await tx.episodios.insertar(episodio);
    for (const [unidad, digest] of bases) await tx.importacion.guardarBase(unidad, digest);
    for (const evento of vigente.eventosNuevos) await tx.bitacora.agregar(evento);
    await tx.bitacora.agregar({
      ts: reloj.ahora().toISOString(),
      evento: "importacion",
      origen: "v2",
      datos: {
        nuevos: vigente.nuevos,
        actualizados: vigente.actualizados,
        conflictos: vigente.conflictos,
        eventosV1: vigente.eventosNuevos.length,
      },
    });
    return vigente;
  });
}
