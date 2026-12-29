/** Escribe un `cola.json` en formato v1 para volver atrás a mano (plan §5.5). */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { estadoEpisodio } from "../../compartido/estados.ts";
import { ZONA } from "../../compartido/fechas.ts";
import { NOMBRES_RED, REDES } from "../../compartido/redes.ts";
import type { Episodio } from "../../compartido/tipos.ts";
import { ErrorDominio } from "../dominio/errores.ts";
import type { Almacen, Tx } from "../puertos/almacen.ts";
import { exigirFuera } from "./rutas-protegidas.ts";

const APROBACION_VACIA = { por: null, fecha: null, huella: null, textoDelSi: null };

/** Un episodio como ítem de `cola.json`. Las fechas por red no existen en v1. */
export function aFormatoV1(episodio: Episodio) {
  const redes = Object.fromEntries(
    REDES.map((red) => {
      const p = episodio.redes[red];
      return [
        red,
        {
          ...(red === "youtube" ? { titulo: p.titulo ?? "" } : {}),
          texto: p.texto,
          hashtags: p.hashtags,
          estado: p.estado,
          idempotencyKey: p.idempotencyKey,
          idRemoto: p.idRemoto,
          url: p.url,
          ultimoError: p.ultimoError,
          ...(p.nota === null ? {} : { nota: p.nota }),
        },
      ];
    }),
  );
  return {
    id: episodio.id,
    episodio: episodio.numero,
    video: episodio.video,
    videoSha256: episodio.videoSha256,
    portada: { archivo: episodio.portada },
    fechaHora: episodio.fechaHora,
    madeForKids: episodio.madeForKids,
    aiDisclosure: episodio.aiDisclosure,
    estado: estadoEpisodio(episodio),
    aprobacion: episodio.aprobacion ?? APROBACION_VACIA,
    redes,
  };
}

/** Lo que anota `reenlazarLista`. */
interface Reenlace {
  antes: { video: string; portada: string | null };
  video: string;
  portada: string | null;
}

/** v1 solo opera `projects/`: no conoce la carpeta `out/`. */
const fueraDeV1 = (episodio: Episodio) =>
  [episodio.video, episodio.portada].some((ruta) => ruta?.startsWith("out/"));

/**
 * Un episodio reenlazado vuelve a sus rutas de `projects/` (las guarda la bitácora) mientras siga
 * usando los archivos con los que se reenlazó: así no desaparece de la cola de v1.
 */
async function conRutasV1(tx: Tx, episodio: Episodio): Promise<Episodio> {
  if (!fueraDeV1(episodio)) return episodio;
  const { eventos } = await tx.bitacora.listar({
    episodioId: episodio.id,
    evento: "reenlace",
    limite: 1,
  });
  const datos = eventos[0]?.datos as Reenlace | undefined;
  if (!datos) return episodio;
  return {
    ...episodio,
    video: episodio.video === datos.video ? datos.antes.video : episodio.video,
    portada: episodio.portada === datos.portada ? datos.antes.portada : episodio.portada,
  };
}

function avisosDeExclusion(excluidos: readonly Episodio[], incluidos: readonly Episodio[]) {
  const avisos = excluidos.map(
    (e) =>
      `${e.id} (episodio ${e.numero}) NO se exportó: usa archivos de «out/», que v1 no puede operar. Publícalo desde v2.`,
  );
  const ultimo = Math.max(0, ...incluidos.map((e) => e.numero));
  const huecos = excluidos.map((e) => e.numero).filter((numero) => numero < ultimo);
  if (huecos.length > 0) {
    avisos.push(
      `La numeración de cola.json queda con huecos: faltan ${huecos.sort((a, b) => a - b).join(", ")}.`,
    );
  }
  return avisos;
}

function avisosDe(episodio: Episodio): string[] {
  const avisos = REDES.flatMap((red) => {
    const fecha = episodio.redes[red].fechaHora;
    return fecha === null
      ? []
      : [`${episodio.id} / ${NOMBRES_RED[red]}: v1 no admite la fecha propia ${fecha}.`];
  });
  if (episodio.portada === null) avisos.push(`${episodio.id}: v1 necesita una portada.`);
  return avisos;
}

export interface ResultadoExportacion {
  archivo: string;
  episodios: number;
  avisos: string[];
}

export async function exportarV1(opciones: {
  almacen: Almacen;
  salida: string;
  /** Raíz de contenido y repositorio de v1. */
  protegidas: readonly string[];
}): Promise<ResultadoExportacion> {
  const salida = path.resolve(opciones.salida);
  const archivo = path.join(salida, "cola.json");
  await exigirFuera(archivo, opciones.protegidas);

  const restaurados: string[] = [];
  const todos = await opciones.almacen.leer(async (tx) => {
    const lista: Episodio[] = [];
    for (const episodio of await tx.episodios.listar()) {
      const v1 = await conRutasV1(tx, episodio);
      if (fueraDeV1(episodio) && !fueraDeV1(v1)) restaurados.push(episodio.id);
      lista.push(v1);
    }
    return lista;
  });
  const episodios = todos.filter((e) => !fueraDeV1(e));
  const excluidos = todos.filter(fueraDeV1);
  const cola = {
    version: 1,
    marca: "pioexplora",
    zonaHoraria: ZONA,
    items: episodios.map(aFormatoV1),
  };
  await mkdir(salida, { recursive: true });
  try {
    // `wx`: nunca sobrescribe.
    await writeFile(archivo, `${JSON.stringify(cola, null, 2)}\n`, { flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    throw new ErrorDominio("bloqueado", `Ya existe «${archivo}»: no se sobrescribe.`);
  }
  const avisos = [
    ...restaurados.map(
      (id) =>
        `${id}: se exportó con sus rutas originales de projects/ (v2 usa out/); no borres esos archivos.`,
    ),
    ...avisosDeExclusion(excluidos, episodios),
    ...episodios.flatMap(avisosDe),
  ];
  return { archivo, episodios: episodios.length, avisos };
}
