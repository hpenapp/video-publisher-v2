/**
 * Como `crearRaiz`, pero con medios de verdad: un video de 2 s (270×480, H.264 + AAC) generado
 * con `ffmpeg` y una portada PNG de 1080×1920, todo en `os.tmpdir()`. Cada episodio recibe su
 * propia copia del video (con un título distinto en los metadatos) para que los hashes difieran,
 * como en la cola real.
 */
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { REDES } from "../../src/compartido/redes.ts";
import { calcularHuella } from "../../src/server/dominio/huella.ts";
import { AHORA, crearEpisodio } from "./fabricas.ts";
import { crearRaiz, type Raiz } from "./raiz.ts";

const ejecutar = promisify(execFile);
const sha = (datos: Buffer) => createHash("sha256").update(datos).digest("hex");

async function ffmpeg(argumentos: string[]): Promise<void> {
  try {
    await ejecutar("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", ...argumentos]);
  } catch (error) {
    throw new Error(`ffmpeg falló: ${(error as Error).message}`);
  }
}

export interface MediosReales {
  video: string;
  portada: string;
}

/** Genera el video y la portada base dentro de `carpeta`. */
export async function generarMedios(carpeta: string): Promise<MediosReales> {
  await mkdir(carpeta, { recursive: true });
  const video = path.join(carpeta, "base.mp4");
  const portada = path.join(carpeta, "portada.png");
  await ffmpeg([
    ...["-f", "lavfi", "-i", "testsrc2=size=270x480:rate=30:duration=2"],
    ...["-f", "lavfi", "-i", "sine=frequency=440:duration=2"],
    ...["-c:v", "libx264", "-c:a", "aac", "-pix_fmt", "yuv420p", "-movflags", "+faststart"],
    ...["-shortest", video],
  ]);
  await ffmpeg([
    ...["-f", "lavfi", "-i", "testsrc2=size=1080x1920:rate=1"],
    ...["-frames:v", "1", portada],
  ]);
  return { video, portada };
}

export async function crearRaizReal({
  episodios = 14,
}: {
  episodios?: number;
} = {}): Promise<Raiz> {
  const raiz = await crearRaiz({ episodios });
  const medios = await generarMedios(path.join(raiz.base, "medios"));
  const hashPortada = sha(await readFile(medios.portada));

  for (const item of raiz.cola.items) {
    const video = path.join(raiz.raiz, ...item.video.split("/"));
    const portada = path.join(raiz.raiz, ...item.portada.archivo.split("/"));
    await ffmpeg([
      "-i",
      medios.video,
      "-c",
      "copy",
      "-metadata",
      `title=${item.id}`,
      "-movflags",
      "+faststart",
      video,
    ]);
    await copyFile(medios.portada, portada);

    item.videoSha256 = sha(await readFile(video));
    for (const red of REDES) {
      item.redes[red].idempotencyKey =
        `ep${String(item.episodio).padStart(2, "0")}-${red}-${item.videoSha256.slice(0, 12)}`;
    }
    if (item.aprobacion.huella !== null) {
      const firmado = crearEpisodio({
        id: item.id,
        numero: item.episodio,
        fechaHora: item.fechaHora,
        redes: Object.fromEntries(
          REDES.map((red) => [
            red,
            {
              titulo: item.redes[red].titulo ?? null,
              texto: item.redes[red].texto,
              hashtags: item.redes[red].hashtags,
            },
          ]),
        ),
      });
      item.aprobacion = {
        ...item.aprobacion,
        fecha: AHORA.toISOString(),
        huella: calcularHuella(firmado, item.videoSha256, hashPortada),
      };
    }
  }
  await raiz.guardarCola();
  return raiz;
}
