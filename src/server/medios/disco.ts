/** Medios en disco, solo lectura (plan §5.3). */
import { createReadStream, type Dirent } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { ErrorDominio, RutaProhibida } from "../dominio/errores.ts";
import {
  type AlmacenMedios,
  carpetaNumerada,
  esRutaDeMedio,
  type ListaMedios,
} from "../puertos/medios.ts";

/** Un `publicacion.md` real pesa unos pocos KB. */
const MAXIMO_TEXTO = 100_000;
const NO_EXISTE = new Set(["ENOENT", "ENOTDIR"]);

function noExiste(error: unknown): boolean {
  return NO_EXISTE.has((error as NodeJS.ErrnoException).code ?? "");
}

async function entradas(carpeta: string): Promise<Dirent[]> {
  try {
    return await readdir(carpeta, { withFileTypes: true });
  } catch (error) {
    if (noExiste(error)) return [];
    throw error;
  }
}

/** Orden numérico: 2 antes que 10 y que 120. */
const enOrden = (a: string, b: string) => a.localeCompare(b, "es", { numeric: true });

export function crearMediosDisco(raiz: string): AlmacenMedios {
  /** Ruta real y metadatos, o `null` si no existe. */
  async function resolver(ruta: string) {
    if (!esRutaDeMedio(ruta)) throw new RutaProhibida();
    try {
      const raizReal = await realpath(raiz);
      const real = await realpath(path.join(raizReal, ...ruta.split("/")));
      // Un enlace o una junction no puede sacar de las carpetas de medios ni cambiar el tipo.
      const [primera = "", ...resto] = path.relative(raizReal, real).split(path.sep);
      // En Windows la carpeta puede llamarse «Out»: `realpath` devuelve las mayúsculas del disco.
      const base = /^(out|projects)$/i.test(primera) ? primera.toLowerCase() : primera;
      const dentro = [base, ...resto].join("/");
      if (path.isAbsolute(dentro) || !esRutaDeMedio(dentro)) throw new RutaProhibida();
      const datos = await stat(real, { bigint: true });
      return datos.isFile() ? { real, datos } : null;
    } catch (error) {
      if (noExiste(error)) return null;
      throw error;
    }
  }

  async function existe(ruta: string): Promise<boolean> {
    try {
      return (await resolver(ruta)) !== null;
    } catch (error) {
      if (error instanceof RutaProhibida) return false;
      throw error;
    }
  }

  async function carpetasSalida() {
    return (await entradas(path.join(raiz, "out")))
      .filter((e) => e.isDirectory() && carpetaNumerada(e.name))
      .map((e) => e.name)
      .sort(enOrden);
  }

  return {
    carpetasSalida,

    async leerPublicacion(carpeta) {
      if (!carpetaNumerada(carpeta) || !esRutaDeMedio(`out/${carpeta}/x.mp4`)) {
        throw new RutaProhibida();
      }
      try {
        const raizReal = await realpath(raiz);
        const real = await realpath(path.join(raizReal, "out", carpeta, "publicacion.md"));
        const partes = path.relative(raizReal, real).split(path.sep);
        // Un enlace no puede sacar la lectura de `out/` ni cambiar de archivo.
        if (
          partes.length !== 3 ||
          partes[0]?.toLowerCase() !== "out" ||
          partes[2]?.toLowerCase() !== "publicacion.md"
        ) {
          throw new RutaProhibida();
        }
        const datos = await stat(real);
        if (datos.size > MAXIMO_TEXTO) {
          throw new ErrorDominio("datos_invalidos", "publicacion.md es demasiado grande.");
        }
        return await readFile(real, "utf8");
      } catch (error) {
        if (noExiste(error)) return null;
        throw error;
      }
    },

    async info(ruta) {
      const medio = await resolver(ruta);
      if (!medio) return null;
      return {
        tamano: Number(medio.datos.size),
        mtimeNs: String(medio.datos.mtimeNs),
        tipo: medio.real.toLowerCase().endsWith(".mp4") ? "video/mp4" : "image/png",
      };
    },

    async abrir(ruta, rango) {
      const medio = await resolver(ruta);
      if (!medio) throw new ErrorDominio("no_encontrado", "No existe el archivo.");
      return createReadStream(medio.real, rango ? { start: rango.inicio, end: rango.fin } : {});
    },

    async listar() {
      const lista: ListaMedios = { videos: [], portadas: [] };

      /** Videos `<slug>-v<N>.mp4` de una carpeta. */
      async function videosDe(carpeta: string, relativa: string, slug: string) {
        for (const { name } of await entradas(carpeta)) {
          if (!name.startsWith(`${slug}-v`)) continue;
          const version = /^(\d+)\.mp4$/.exec(name.slice(slug.length + 2))?.[1];
          const ruta = `${relativa}/${name}`;
          if (version && (await existe(ruta))) {
            lista.videos.push({ ruta, slug, version: Number(version) });
          }
        }
      }

      async function portadasDe(carpeta: string, relativa: string) {
        for (const { name } of await entradas(carpeta)) {
          const ruta = `${relativa}/${name}`;
          if (/^portada-.+-1080x1920\.png$/.test(name) && (await existe(ruta))) {
            lista.portadas.push({ ruta });
          }
        }
      }

      const proyectos = path.join(raiz, "projects");
      // Solo dos niveles fijos: nunca se recorre `node_modules`.
      for (const proyecto of await entradas(proyectos)) {
        const slug = proyecto.name;
        if (!proyecto.isDirectory() || slug === "node_modules") continue;
        await videosDe(path.join(proyectos, slug, "out"), `projects/${slug}/out`, slug);
      }
      await portadasDe(
        path.join(proyectos, "publicacion", "portadas"),
        "projects/publicacion/portadas",
      );

      // `out/<NNN-slug>/`: video y portada juntos.
      const salida = path.join(raiz, "out");
      for (const slug of await carpetasSalida()) {
        await videosDe(path.join(salida, slug), `out/${slug}`, slug);
        await portadasDe(path.join(salida, slug), `out/${slug}`);
      }

      lista.videos.sort(
        (a, b) => enOrden(a.slug, b.slug) || a.version - b.version || enOrden(a.ruta, b.ruta),
      );
      lista.portadas.sort((a, b) => enOrden(a.ruta, b.ruta));
      return lista;
    },
  };
}
