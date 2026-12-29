/** Datos sintéticos; fechas relativas a un reloj fijo. */
import { diaCdmx, sumarDias } from "../../src/compartido/fechas.ts";
import { claveIdempotencia, REDES, type Red } from "../../src/compartido/redes.ts";
import type { Episodio, Publicacion } from "../../src/compartido/tipos.ts";
import type { Entrante } from "../../src/server/puertos/almacen.ts";

/** 10 de enero de 2030 a las 12:00 en CDMX. */
export const AHORA = new Date("2030-01-10T18:00:00Z");

export const SHA_VIDEO = "a".repeat(64);
export const SHA_PORTADA = "b".repeat(64);

/** Fecha a `dias` de «hoy» (según AHORA) a la hora indicada. */
export function fechaRelativa(dias: number, hora = "15:00"): string {
  return `${sumarDias(diaCdmx(AHORA), dias)}T${hora}:00-06:00`;
}

export function crearPublicacion(red: Red, cambios: Partial<Publicacion> = {}): Publicacion {
  return {
    red,
    titulo: red === "youtube" ? "Un título de prueba" : null,
    texto: "Los leones duermen mucho.",
    hashtags: ["#leones", "#niños"],
    fechaHora: null,
    estado: "borrador",
    idempotencyKey: claveIdempotencia(1, red, SHA_VIDEO),
    ciclo: 1,
    idRemoto: null,
    url: null,
    ultimoError: null,
    nota: null,
    ...cambios,
  };
}

export type CambiosEpisodio = Partial<Omit<Episodio, "redes">> & {
  /** Se aplica a las cuatro redes. */
  todas?: Partial<Publicacion>;
  redes?: Partial<Record<Red, Partial<Publicacion>>>;
};

export function crearEpisodio({ todas, redes, ...cambios }: CambiosEpisodio = {}): Episodio {
  const numero = cambios.numero ?? 1;
  return {
    id: `ep${String(numero).padStart(2, "0")}-prueba`,
    numero,
    version: 1,
    video: "projects/prueba/out/prueba-v1.mp4",
    videoSha256: SHA_VIDEO,
    portada: "projects/publicacion/portadas/portada-prueba-1080x1920.png",
    fechaHora: fechaRelativa(5),
    madeForKids: true,
    aiDisclosure: true,
    aprobacion: null,
    ...cambios,
    redes: Object.fromEntries(
      REDES.map((red) => [
        red,
        crearPublicacion(red, {
          idempotencyKey: claveIdempotencia(numero, red, SHA_VIDEO),
          ...todas,
          ...redes?.[red],
        }),
      ]),
    ) as Record<Red, Publicacion>,
  };
}

export function conAprobacion(huella: string): Episodio["aprobacion"] {
  return { por: "local", fecha: AHORA.toISOString(), huella, textoDelSi: "Sí, publica" };
}

/** Un entrante de la bandeja «Por revisar»; los textos son los de `crearPublicacion`. */
export function crearEntrante(cambios: Partial<Entrante> = {}): Entrante {
  const numero = cambios.numero ?? 7;
  const carpeta = `${String(numero).padStart(3, "0")}-prueba`;
  return {
    id: `ep${String(numero).padStart(2, "0")}-prueba`,
    carpeta,
    numero,
    nombre: "prueba",
    video: `out/${carpeta}/${carpeta}-v1.mp4`,
    videoSha256: SHA_VIDEO,
    portada: `out/${carpeta}/portada-${carpeta}-1080x1920.png`,
    portadaSha256: SHA_PORTADA,
    datos: {
      fechaHora: null,
      madeForKids: true,
      aiDisclosure: false,
      redes: Object.fromEntries(
        REDES.map((red) => {
          const { titulo, texto, hashtags } = crearPublicacion(red);
          return [red, { titulo, texto, hashtags }];
        }),
      ) as Entrante["datos"]["redes"],
    },
    fechaPropuesta: fechaRelativa(1),
    estado: "por_revisar",
    nota: null,
    confirmada: true,
    creadoEn: AHORA.toISOString(),
    actualizadoEn: AHORA.toISOString(),
    resueltoEn: null,
    ...cambios,
  };
}
