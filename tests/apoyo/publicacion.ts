/** Atajos para publicar en la aplicación de prueba (episodios 9 y 10: borrador también en v1). */
import { randomUUID } from "node:crypto";
import type { Red } from "../../src/compartido/redes.ts";
import { crearPublicadores } from "../../src/server/publicadores/indice.ts";
import type { Trabajo } from "../../src/server/puertos/almacen.ts";
import { crearLectorEntorno } from "../../src/server/puertos/entorno.ts";
import type {
  ContextoPublicacion,
  Publicadores,
  ResultadoPublicacion,
} from "../../src/server/puertos/publicador.ts";
import { crearAppPrueba, type OpcionesApp } from "./app.ts";
import { AHORA } from "./fabricas.ts";

export interface Pedido {
  inmediato?: boolean;
  clave?: string;
  huella?: string;
}

export async function montarPublicacion(opciones: OpcionesApp = {}) {
  const app = await crearAppPrueba({
    ...opciones,
    env: { VP_PUBLICACION: "simulador", ...opciones.env },
  });
  await app.aprobar(9);

  const publicar = async (n: number, redes: Red[], pedido: Pedido = {}) =>
    app.pedir("POST", `/api/episodios/${app.idDe(n)}/publicar`, {
      cuerpo: {
        redes,
        inmediato: pedido.inmediato ?? false,
        huella: pedido.huella ?? (await app.vista(n)).huellaActual,
      },
      cabeceras: { "idempotency-key": pedido.clave ?? randomUUID() },
    });
  const trabajos = async (): Promise<Trabajo[]> =>
    (await app.almacen.leer((tx) => tx.trabajos.listar(1000))).toSorted((a, b) =>
      a.creadoEn.localeCompare(b.creadoEn),
    );
  /** Atiende la cola hasta vaciarla. */
  const atender = async () => {
    while (await app.trabajador.procesarSiguiente()) {
      // Siguiente.
    }
  };
  return { ...app, publicar, trabajos, atender };
}

export type Conducta = (contexto: ContextoPublicacion, red: Red) => Promise<ResultadoPublicacion>;

export const exito: Conducta = async (contexto, red) => {
  await contexto.puntoSinRetorno(`id-${red}`);
  return { estado: "programado", idRemoto: `id-${red}`, url: null, nota: null };
};

/** Publicadores que solo registran las llamadas y hacen lo que diga la prueba. */
export function publicadoresEspia(conducta: Conducta = exito, faltan: () => string[] = () => []) {
  const llamadas: Red[] = [];
  const base = crearPublicadores({
    modo: "desactivada",
    lector: crearLectorEntorno({}),
    reloj: { ahora: () => AHORA },
  });
  const publicadores = Object.fromEntries(
    Object.values(base).map((publicador) => [
      publicador.red,
      {
        ...publicador,
        faltantes: faltan,
        publicar: (_episodio: unknown, contexto: ContextoPublicacion) => {
          llamadas.push(publicador.red);
          return conducta(contexto, publicador.red);
        },
      },
    ]),
  ) as Publicadores;
  return { publicadores, llamadas };
}
