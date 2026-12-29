/** `content-creator` falso en `os.tmpdir()`: bytes ficticios y fechas relativas a `AHORA`. */
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { REDES, type Red } from "../../src/compartido/redes.ts";
import type { EstadoRed } from "../../src/compartido/tipos.ts";
import { calcularHuella } from "../../src/server/dominio/huella.ts";
import { AHORA, crearEpisodio, fechaRelativa } from "./fabricas.ts";

export interface RedV1 {
  titulo?: string;
  texto: string;
  hashtags: string[];
  estado: EstadoRed;
  idempotencyKey: string;
  idRemoto: string | null;
  url: string | null;
  ultimoError: string | null;
  nota?: string;
}

export interface ItemV1 {
  id: string;
  episodio: number;
  video: string;
  videoSha256: string;
  portada: { archivo: string };
  fechaHora: string;
  madeForKids: boolean;
  aiDisclosure: boolean;
  estado: EstadoRed;
  aprobacion: {
    por: string | null;
    fecha: string | null;
    huella: string | null;
    textoDelSi: string | null;
  };
  redes: Record<Red, RedV1>;
}

export interface ColaV1 {
  version: number;
  marca: string;
  zonaHoraria: string;
  items: ItemV1[];
}

const sha = (datos: string | Buffer) => createHash("sha256").update(datos).digest("hex");

type Ajuste = Partial<Pick<RedV1, "estado" | "idRemoto" | "url" | "nota">>;

/** Combinaciones reales de la cola (plan §1). */
function ajustesDe(numero: number): Partial<Record<Red, Ajuste>> {
  const id = (red: Red) => `remoto-${red}-${numero}`;
  const nota = "Programado. Revisa en el panel.";
  const url = (red: Red) => `https://ejemplo.invalid/${red}/${numero}`;
  if (numero === 1) {
    return {
      youtube: { estado: "publicado", idRemoto: id("youtube"), url: url("youtube"), nota },
      tiktok: { estado: "publicado", url: url("tiktok") },
      instagram: { estado: "programado" },
      facebook: { estado: "programado", idRemoto: id("facebook"), nota },
    };
  }
  if (numero <= 8) {
    return {
      youtube: { estado: "programado", idRemoto: id("youtube"), url: url("youtube"), nota },
      tiktok: { estado: "programado" },
      instagram: { estado: "aprobado" },
      facebook: { estado: "programado", idRemoto: id("facebook"), nota },
    };
  }
  return {};
}

function crearItem(numero: number): { item: ItemV1; video: string; portada: string } {
  const slug = `animal-${numero}`;
  const id = `ep${String(numero).padStart(2, "0")}-${slug}`;
  const bytesVideo = `video ficticio ${numero}`;
  const bytesPortada = `portada ficticia ${numero}`;
  const videoSha256 = sha(bytesVideo);
  const ajustes = ajustesDe(numero);
  const aprobado = numero <= 8;

  const redes = Object.fromEntries(
    REDES.map((red) => {
      const datos: RedV1 = {
        ...(red === "youtube" ? { titulo: `¿Qué hace el animal ${numero}? 🦁` } : {}),
        texto: `Texto del episodio ${numero} para ${red}.\nSegunda línea «con comillas».`,
        hashtags: ["#PioExplora", "#niños"],
        estado: "borrador",
        idempotencyKey: `ep${String(numero).padStart(2, "0")}-${red}-${videoSha256.slice(0, 12)}`,
        idRemoto: null,
        url: null,
        ultimoError: null,
        ...ajustes[red],
      };
      return [red, datos];
    }),
  ) as Record<Red, RedV1>;

  const item: ItemV1 = {
    id,
    episodio: numero,
    video: `projects/${slug}/out/${slug}-v1.mp4`,
    videoSha256,
    portada: { archivo: `projects/publicacion/portadas/portada-${id}-1080x1920.png` },
    fechaHora: fechaRelativa(numero),
    madeForKids: true,
    aiDisclosure: true,
    estado: numero === 1 ? "programado" : aprobado ? "aprobado" : "borrador",
    aprobacion: { por: null, fecha: null, huella: null, textoDelSi: null },
    redes,
  };
  if (aprobado) {
    const firmado = crearEpisodio({
      id,
      numero,
      fechaHora: item.fechaHora,
      redes: Object.fromEntries(
        REDES.map((red) => [
          red,
          {
            titulo: redes[red].titulo ?? null,
            texto: redes[red].texto,
            hashtags: redes[red].hashtags,
          },
        ]),
      ),
    });
    item.aprobacion = {
      por: "autor",
      fecha: AHORA.toISOString(),
      huella: calcularHuella(firmado, videoSha256, sha(bytesPortada)),
      textoDelSi: "sí",
    };
  }
  return { item, video: bytesVideo, portada: bytesPortada };
}

export interface Raiz {
  /** Carpeta temporal que contiene todo; aquí caben la base y las salidas. */
  base: string;
  raiz: string;
  cola: ColaV1;
  rutaCola: string;
  rutaBitacora: string;
  guardarCola(): Promise<void>;
  escribir(relativa: string, contenido: string): Promise<void>;
  /** Huella de nombres, contenido y fechas de todo el árbol de `raiz`. */
  huellaArbol(): Promise<string>;
  borrar(): Promise<void>;
}

export async function crearRaiz({ episodios = 3 }: { episodios?: number } = {}): Promise<Raiz> {
  const base = await mkdtemp(path.join(os.tmpdir(), "vp-raiz-"));
  const raiz = path.join(base, "content-creator");
  const publicacion = path.join(raiz, "projects", "publicacion");

  const escribir = async (relativa: string, contenido: string) => {
    const destino = path.join(raiz, ...relativa.split("/"));
    await mkdir(path.dirname(destino), { recursive: true });
    await writeFile(destino, contenido);
  };

  const cola: ColaV1 = {
    version: 1,
    marca: "pioexplora",
    zonaHoraria: "America/Mexico_City",
    items: [],
  };
  for (let numero = 1; numero <= episodios; numero += 1) {
    const { item, video, portada } = crearItem(numero);
    cola.items.push(item);
    await escribir(item.video, video);
    await escribir(item.portada.archivo, portada);
  }
  await mkdir(publicacion, { recursive: true });

  const resultado: Raiz = {
    base,
    raiz,
    cola,
    rutaCola: path.join(publicacion, "cola.json"),
    rutaBitacora: path.join(publicacion, "bitacora.jsonl"),
    guardarCola: () => writeFile(resultado.rutaCola, `${JSON.stringify(cola, null, 2)}\n`),
    escribir,
    async huellaArbol() {
      const entradas = await readdir(raiz, { recursive: true });
      const lineas = await Promise.all(
        entradas.sort().map(async (relativa) => {
          const ruta = path.join(raiz, relativa);
          const datos = await stat(ruta, { bigint: true });
          const contenido = datos.isFile() ? sha(await readFile(ruta)) : "carpeta";
          return `${relativa} ${contenido} ${datos.mtimeNs}`;
        }),
      );
      return sha(lineas.join("\n"));
    },
    borrar: () => rm(base, { recursive: true, force: true }),
  };
  await resultado.guardarCola();
  await writeFile(
    resultado.rutaBitacora,
    `${JSON.stringify({ ts: "2030-01-09T10:00:00-06:00", evento: "creacion", items: episodios })}\n`,
  );
  return resultado;
}
