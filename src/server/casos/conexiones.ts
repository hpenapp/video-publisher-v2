/**
 * Diagnóstico de cada red (plan §6). De las variables solo sale el nombre y si están: jamás
 * su valor. La comprobación contra la plataforma es manual y solo existe en modo `real`.
 */
import { REDES, type Red } from "../../compartido/redes.ts";
import type { ModoPublicacion } from "../config.ts";
import {
  type LectorEntorno,
  usaZernio,
  type VariablePlataforma,
  variablesDe,
} from "../puertos/entorno.ts";
import type { Comprobacion, Publicadores } from "../puertos/publicador.ts";
import { ocultar } from "../seguridad/ocultar.ts";
import { sinRutas } from "../seguridad/sin-rutas.ts";

export type EstadoConexion = "listo" | "parcial" | "falta";

export interface Conexion {
  red: Red;
  estado: EstadoConexion;
  variables: { nombre: VariablePlataforma; presente: boolean; obligatoria: boolean }[];
  instrucciones: string[];
  notas: string[];
  comprobacion: Comprobacion | null;
}

const DEFINIR =
  "Define las variables en Windows («Editar las variables de entorno de tu cuenta») y reinicia la aplicación.";

/** Instagram y TikTok cuando pasan por Zernio (existe `ZERNIO_API_KEY`). */
const GUIA_ZERNIO: Record<"instagram" | "tiktok", { instrucciones: string[]; notas: string[] }> = {
  instagram: {
    instrucciones: [
      "En zernio.com, conecta tu cuenta profesional de Instagram.",
      "La clave de API (ZERNIO_API_KEY) va en .env o en las variables de Windows.",
      DEFINIR,
    ],
    notas: [
      "Programa por Zernio: se publica solo a la hora fijada, aunque la PC esté apagada.",
      "Límites de Zernio: 25 posts por hora y cuenta; 60 peticiones por minuto.",
      "Si quitas ZERNIO_API_KEY, vuelve la vía directa de Meta (solo «publicar ahora»).",
    ],
  },
  tiktok: {
    instrucciones: [
      "En zernio.com, conecta tu cuenta de TikTok Business.",
      "La clave de API (ZERNIO_API_KEY) va en .env o en las variables de Windows.",
      DEFINIR,
    ],
    notas: [
      "Programa por Zernio: se publica solo, en público y sin pasar por el buzón del celular.",
      "Límites de Zernio: 25 posts por hora y cuenta; 60 peticiones por minuto.",
      "Si quitas ZERNIO_API_KEY, vuelve el buzón de TikTok.",
    ],
  },
};

const GUIA: Record<Red, { instrucciones: string[]; notas: string[] }> = {
  youtube: {
    instrucciones: [
      "En Google Cloud, activa «YouTube Data API v3» y crea un cliente OAuth.",
      "Autoriza el canal con el permiso youtube.upload y guarda el refresh token.",
      DEFINIR,
    ],
    notas: ["Sube en privado con fecha de publicación. La portada se pone a mano en Studio."],
  },
  facebook: {
    instrucciones: [
      "En Meta for Developers, crea una app con acceso a tu página.",
      "Genera un token de página con permisos para publicar videos y copia el id de la página.",
      DEFINIR,
    ],
    notas: ["Programa reels de 10 minutos a 29 días en adelante. META_GRAPH_VERSION es opcional."],
  },
  instagram: {
    instrucciones: [
      "Vincula una cuenta profesional de Instagram con tu página de Facebook.",
      "Usa el token de la página y copia el id de la cuenta de Instagram.",
      DEFINIR,
    ],
    notas: ["La API no programa: solo «publicar ahora», o a mano en Meta Business Suite."],
  },
  tiktok: {
    instrucciones: [
      "En TikTok for Developers, crea una app con el permiso video.upload.",
      "Vía recomendada: las tres variables CLIENT_KEY, CLIENT_SECRET y REFRESH_TOKEN.",
      "Vía alternativa: solo TIKTOK_ACCESS_TOKEN (caduca pronto).",
      DEFINIR,
    ],
    notas: ["Solo llega al buzón: el texto, la etiqueta de IA y la hora se ponen en el celular."],
  },
};

/** Estado de Zernio; nunca lleva la clave, solo si está. */
export interface ConexionZernio {
  /** `listo`: hay clave; `falta`: sin clave (Instagram y TikTok usan la vía directa). */
  estado: "listo" | "falta";
  variable: { nombre: "ZERNIO_API_KEY"; presente: boolean };
  /** Resultado de la última comprobación por red (cuenta conectada o qué falta). */
  cuentas: { red: "instagram" | "tiktok"; ok: boolean; mensaje: string }[];
  instrucciones: string[];
  notas: string[];
}

const GUIA_CLAVE = {
  instrucciones: [
    "Crea una cuenta en zernio.com y conecta Instagram y TikTok.",
    "Genera una clave de API y guárdala como ZERNIO_API_KEY en el archivo .env (npm start lo carga) o en Windows.",
    "Reinicia la aplicación: Instagram y TikTok se programarán por Zernio.",
  ],
  notas: [
    "Los videos y el acceso a esas cuentas pasan por Zernio (un tercero).",
    "Sin la clave, Instagram publica con la API de Meta (solo «publicar ahora») y TikTok llega al buzón.",
    "Límites de Zernio: 25 posts por hora y cuenta; 60 peticiones por minuto.",
  ],
};

export interface DependenciasConexiones {
  modo: ModoPublicacion;
  lector: LectorEntorno;
  publicadores: Publicadores;
  /** Solo para `ocultar()`. */
  entorno: Record<string, string | undefined>;
}

export function crearCasosConexiones(deps: DependenciasConexiones) {
  const { modo, lector, publicadores, entorno } = deps;
  const comprobadas = new Map<Red, Comprobacion>();

  function diagnosticar(red: Red): Conexion {
    const { obligatorias, opcionales } = variablesDe(red, lector);
    const variables = [...obligatorias, ...opcionales].map((nombre) => ({
      nombre,
      presente: lector.leer(nombre) !== undefined,
      obligatoria: obligatorias.includes(nombre),
    }));
    const exigidas = variables.filter((v) => v.obligatoria);
    const presentes = exigidas.filter((v) => v.presente).length;
    return {
      red,
      estado: presentes === exigidas.length ? "listo" : presentes > 0 ? "parcial" : "falta",
      variables,
      ...(usaZernio(lector) && (red === "instagram" || red === "tiktok")
        ? GUIA_ZERNIO[red]
        : GUIA[red]),
      comprobacion: comprobadas.get(red) ?? null,
    };
  }

  function zernio(): ConexionZernio {
    const presente = usaZernio(lector);
    return {
      estado: presente ? "listo" : "falta",
      variable: { nombre: "ZERNIO_API_KEY", presente },
      cuentas: presente
        ? (["instagram", "tiktok"] as const).flatMap((red) => {
            const resultado = comprobadas.get(red);
            return resultado ? [{ red, ok: resultado.ok, mensaje: resultado.mensaje }] : [];
          })
        : [],
      ...GUIA_CLAVE,
    };
  }

  const listar = () => ({ redes: REDES.map(diagnosticar), zernio: zernio() });

  async function comprobar() {
    // Fuera de `real` no se lee el registro ni se hace red.
    if (modo !== "real") return listar();
    await lector.refrescar();
    for (const red of REDES) {
      const resultado = await publicadores[red].comprobar();
      if (resultado) {
        const mensaje = sinRutas(ocultar(resultado.mensaje, entorno));
        comprobadas.set(red, { ok: resultado.ok, mensaje });
      } else {
        comprobadas.delete(red);
      }
    }
    return listar();
  }

  return { listar, comprobar };
}

export type CasosConexiones = ReturnType<typeof crearCasosConexiones>;
