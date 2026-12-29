/** Variables propias de la aplicación (plan §3). Puro: recibe el entorno. */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

const RAIZ_REPO = fileURLToPath(new URL("../../", import.meta.url));
const HOSTS_LOCALES = ["127.0.0.1", "localhost", "::1"];

const resultadoSimulado = z.enum(["exito", "fallo", "incierto", "colgado"]);
const esquemaGuion = z.strictObject({
  youtube: resultadoSimulado.optional(),
  tiktok: resultadoSimulado.optional(),
  instagram: resultadoSimulado.optional(),
  facebook: resultadoSimulado.optional(),
});

// Los mensajes nunca repiten el valor recibido: alguno puede ser secreto.
const esquema = z.object({
  CONTENT_CREATOR_ROOT: z.string().optional(),
  VP_DATOS: z.string().optional(),
  VP_PUERTO: z
    .string()
    .regex(/^\d{1,5}$/, "debe ser un número de puerto.")
    .transform(Number)
    .refine((puerto) => puerto >= 1 && puerto <= 65535, "debe estar entre 1 y 65535.")
    .default(8790),
  VP_HOST: z.string().default("127.0.0.1"),
  VP_ACCESO_CLAVE: z.string().min(12, "debe tener al menos 12 caracteres.").optional(),
  VP_HOSTS_PERMITIDOS: z
    .string()
    .transform((valor) =>
      valor
        .split(",")
        .map((host) => host.trim())
        .filter(Boolean),
    )
    .refine((hosts) => hosts.every((host) => /^[^\s/]+:\d{1,5}$/.test(host)), {
      message: "cada entrada debe tener la forma host:puerto.",
    })
    .default([]),
  VP_PUBLICACION: z
    .enum(["desactivada", "simulador", "real"], {
      error: "debe ser «desactivada», «simulador» o «real».",
    })
    .default("desactivada"),
  /** `1` activa el aviso de Windows (toast) de las alertas críticas y de atención. */
  VP_AVISOS_WINDOWS: z.enum(["0", "1"], { error: "debe ser 0 o 1." }).default("0"),
  VP_COMENTARIOS_HORAS: z
    .string()
    .regex(/^\d{1,4}$/, "debe ser un número de horas.")
    .transform(Number)
    .refine((n) => n >= 1, "debe ser al menos 1.")
    .default(24),
  VP_LISTO_DIAS: z
    .string()
    .regex(/^\d{1,3}$/, "debe ser un número de días.")
    .transform(Number)
    .refine((n) => n >= 1, "debe ser al menos 1.")
    .default(5),
  VP_SIMULADOR_GUION: z
    .string()
    .transform((valor, contexto) => {
      try {
        return esquemaGuion.parse(JSON.parse(valor));
      } catch {
        contexto.addIssue({
          code: "custom",
          message: "debe ser JSON del tipo {«red»: «exito|fallo|incierto|colgado»}.",
        });
        return z.NEVER;
      }
    })
    .optional(),
});

export type ModoPublicacion = "desactivada" | "simulador" | "real";

export interface Config {
  raizContenido: string;
  rutaDatos: string;
  puerto: number;
  host: string;
  /** Secreta. */
  claveAcceso: string | null;
  hostsPermitidos: string[];
  publicacion: ModoPublicacion;
  guionSimulador: z.infer<typeof esquemaGuion> | null;
  /** Aviso de Windows de las alertas críticas y de atención (solo con `VP_AVISOS_WINDOWS=1`). */
  avisosWindows: boolean;
  /** Un comentario sin responder genera alerta pasadas estas horas. */
  horasComentario: number;
  /** Un aprobado sin programar genera alerta si sale en menos de estos días. */
  diasListoSinProgramar: number;
}

export class ErrorConfig extends Error {
  constructor(problemas: string[]) {
    super(`Configuración no válida:\n- ${problemas.join("\n- ")}`);
    this.name = "ErrorConfig";
  }
}

export function cargarConfig(
  env: Record<string, string | undefined>,
  raizRepo: string = RAIZ_REPO,
): Config {
  // Una variable vacía equivale a no definirla.
  const definidas = Object.fromEntries(
    Object.keys(esquema.shape).flatMap((nombre) => {
      const crudo = env[nombre];
      if (!crudo?.trim()) return [];
      // La clave se usa tal cual: recortarla la desfasaría del valor que busca `ocultar()`.
      return [[nombre, nombre === "VP_ACCESO_CLAVE" ? crudo : crudo.trim()]];
    }),
  );
  const leido = esquema.safeParse(definidas);
  if (!leido.success) {
    throw new ErrorConfig(
      leido.error.issues.map((problema) => `${String(problema.path[0])}: ${problema.message}`),
    );
  }
  const datos = leido.data;
  const problemas: string[] = [];
  if (!HOSTS_LOCALES.includes(datos.VP_HOST)) {
    if (!datos.VP_ACCESO_CLAVE) {
      problemas.push("VP_ACCESO_CLAVE: es obligatoria si VP_HOST no es local.");
    }
    if (datos.VP_HOSTS_PERMITIDOS.length === 0) {
      problemas.push("VP_HOSTS_PERMITIDOS: es obligatoria si VP_HOST no es local.");
    }
  }
  if (datos.VP_SIMULADOR_GUION && datos.VP_PUBLICACION !== "simulador") {
    problemas.push("VP_SIMULADOR_GUION: solo se admite con VP_PUBLICACION=simulador.");
  }
  if (problemas.length > 0) throw new ErrorConfig(problemas);

  return {
    raizContenido: path.resolve(raizRepo, datos.CONTENT_CREATOR_ROOT ?? "../content-creator"),
    rutaDatos: path.resolve(raizRepo, datos.VP_DATOS ?? "data"),
    puerto: datos.VP_PUERTO,
    host: datos.VP_HOST,
    claveAcceso: datos.VP_ACCESO_CLAVE ?? null,
    hostsPermitidos: datos.VP_HOSTS_PERMITIDOS,
    publicacion: datos.VP_PUBLICACION,
    guionSimulador: datos.VP_SIMULADOR_GUION ?? null,
    avisosWindows: datos.VP_AVISOS_WINDOWS === "1",
    horasComentario: datos.VP_COMENTARIOS_HORAS,
    diasListoSinProgramar: datos.VP_LISTO_DIAS,
  };
}
