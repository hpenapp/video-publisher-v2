/** Única puerta a las credenciales de las plataformas (plan §1 y §7.1). */
export const VARIABLES_PLATAFORMAS = [
  "YOUTUBE_CLIENT_ID",
  "YOUTUBE_CLIENT_SECRET",
  "YOUTUBE_REFRESH_TOKEN",
  "META_PAGE_ID",
  "META_PAGE_ACCESS_TOKEN",
  "META_IG_USER_ID",
  "META_GRAPH_VERSION",
  "TIKTOK_ACCESS_TOKEN",
  "TIKTOK_CLIENT_KEY",
  "TIKTOK_CLIENT_SECRET",
  "TIKTOK_REFRESH_TOKEN",
  "ZERNIO_API_KEY",
] as const;

export type VariablePlataforma = (typeof VARIABLES_PLATAFORMAS)[number];

export interface VariablesRed {
  obligatorias: readonly VariablePlataforma[];
  opcionales: readonly VariablePlataforma[];
}

const RENOVACION_TIKTOK = [
  "TIKTOK_CLIENT_KEY",
  "TIKTOK_CLIENT_SECRET",
  "TIKTOK_REFRESH_TOKEN",
] as const;

/** Zernio se usa para Instagram y TikTok cuando existe `ZERNIO_API_KEY`. */
export function usaZernio(lector: LectorEntorno): boolean {
  return lector.leer("ZERNIO_API_KEY") !== undefined;
}

/**
 * Qué necesita cada red (plan §1). TikTok admite dos vías: las tres variables de renovación,
 * o solo `TIKTOK_ACCESS_TOKEN`; las obligatorias son las de la vía que se está usando.
 */
export function variablesDe(
  red: "youtube" | "tiktok" | "instagram" | "facebook",
  lector: LectorEntorno,
): VariablesRed {
  // Con la clave de Zernio, Instagram y TikTok pasan por Zernio; las directas quedan de respaldo.
  if ((red === "instagram" || red === "tiktok") && usaZernio(lector)) {
    return {
      obligatorias: ["ZERNIO_API_KEY"],
      opcionales:
        red === "tiktok"
          ? ["TIKTOK_ACCESS_TOKEN", ...RENOVACION_TIKTOK]
          : ["META_IG_USER_ID", "META_PAGE_ACCESS_TOKEN"],
    };
  }
  if (red === "youtube") {
    return {
      obligatorias: ["YOUTUBE_CLIENT_ID", "YOUTUBE_CLIENT_SECRET", "YOUTUBE_REFRESH_TOKEN"],
      opcionales: [],
    };
  }
  if (red === "tiktok") {
    const renueva = RENOVACION_TIKTOK.every((nombre) => lector.leer(nombre) !== undefined);
    return !renueva && lector.leer("TIKTOK_ACCESS_TOKEN") !== undefined
      ? { obligatorias: ["TIKTOK_ACCESS_TOKEN"], opcionales: RENOVACION_TIKTOK }
      : { obligatorias: RENOVACION_TIKTOK, opcionales: ["TIKTOK_ACCESS_TOKEN"] };
  }
  const identificador = red === "facebook" ? "META_PAGE_ID" : "META_IG_USER_ID";
  return {
    obligatorias: [identificador, "META_PAGE_ACCESS_TOKEN"],
    opcionales: ["META_GRAPH_VERSION"],
  };
}

export function faltantesDe(
  red: "youtube" | "tiktok" | "instagram" | "facebook",
  lector: LectorEntorno,
): VariablePlataforma[] {
  return variablesDe(red, lector).obligatorias.filter(
    (nombre) => lector.leer(nombre) === undefined,
  );
}

export interface LectorEntorno {
  /** `undefined` si no está definida o está vacía. */
  leer(nombre: VariablePlataforma): string | undefined;
  /** Vuelve a consultar el origen, si este puede cambiar con el proceso abierto. */
  refrescar(): Promise<void>;
}

export function crearLectorEntorno(env: Record<string, string | undefined>): LectorEntorno {
  return {
    leer: (nombre) => env[nombre] || undefined,
    refrescar: async () => {},
  };
}
