/** `GET`/`HEAD /media/:id/(video|portada)` con `Range`. El cliente nunca indica rutas. */
import type { FastifyInstance } from "fastify";
import type { CasosEntrantes } from "../casos/entrantes.ts";
import { noExisteEpisodio } from "../casos/episodios.ts";
import { ErrorDominio, RutaProhibida } from "../dominio/errores.ts";
import type { Almacen } from "../puertos/almacen.ts";
import type { AlmacenMedios, TipoMedio } from "../puertos/medios.ts";
import { idDeEntrante, idDeEpisodio } from "./comun.ts";
import { leerRango } from "./rango.ts";

const CLASES: readonly { nombre: "video" | "portada"; tipo: TipoMedio }[] = [
  { nombre: "video", tipo: "video/mp4" },
  { nombre: "portada", tipo: "image/png" },
];

export function rutasMedios(
  app: FastifyInstance,
  deps: { almacen: Almacen; medios: AlmacenMedios; entrantes: CasosEntrantes },
): void {
  const { almacen, medios, entrantes } = deps;

  // Los episodios en `/media/:id/…` y los de la bandeja en `/media/entrantes/:id/…`.
  const FUENTES = [
    {
      prefijo: "/media",
      ruta: async (params: unknown, nombre: "video" | "portada") => {
        const id = idDeEpisodio(params);
        const episodio = await almacen.leer((tx) => tx.episodios.obtener(id));
        if (!episodio) throw noExisteEpisodio();
        return episodio[nombre];
      },
    },
    {
      prefijo: "/media/entrantes",
      ruta: (params: unknown, nombre: "video" | "portada") =>
        entrantes.rutaDeMedio(idDeEntrante(params), nombre),
    },
  ];

  for (const { nombre, tipo } of CLASES) {
    for (const fuente of FUENTES) {
      app.route({
        method: ["GET", "HEAD"],
        url: `${fuente.prefijo}/:id/${nombre}`,
        handler: async (req, reply) => {
          const ruta = await fuente.ruta(req.params, nombre);
          const info = ruta === null ? null : await medios.info(ruta);
          if (ruta === null || !info) {
            throw new ErrorDominio("no_encontrado", "No existe el archivo.");
          }
          if (info.tipo !== tipo) throw new RutaProhibida();

          const etag = `"${info.tamano.toString(16)}-${info.mtimeNs}"`;
          reply.headers({
            "accept-ranges": "bytes",
            "cache-control": "private, no-cache",
            etag,
          });
          if (req.headers["if-none-match"] === etag) return reply.code(304).send();

          // Con un `If-Range` que ya no vale, se envía el archivo entero.
          const siRango = req.headers["if-range"];
          const rango =
            req.method === "GET" && (siRango === undefined || siRango === etag)
              ? leerRango(req.headers.range, info.tamano)
              : null;
          if (rango === "insatisfacible") {
            return reply.code(416).header("content-range", `bytes */${info.tamano}`).send();
          }
          const largo = rango ? rango.fin - rango.inicio + 1 : info.tamano;
          reply.header("content-type", info.tipo).header("content-length", largo);
          if (rango) {
            reply
              .code(206)
              .header("content-range", `bytes ${rango.inicio}-${rango.fin}/${info.tamano}`);
          }
          if (req.method === "HEAD") return reply.send();
          return reply.send(await medios.abrir(ruta, rango ?? undefined));
        },
      });
    }
  }
}
