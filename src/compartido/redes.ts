export const REDES = ["youtube", "tiktok", "instagram", "facebook"] as const;
export type Red = (typeof REDES)[number];

export const NOMBRES_RED: Record<Red, string> = {
  youtube: "YouTube",
  tiktok: "TikTok",
  instagram: "Instagram",
  facebook: "Facebook",
};

export type Unidad = "puntos" | "utf16" | "bytes";

export interface Limite {
  unidad: Unidad;
  maximo: number;
}

export interface ReglasRed {
  /** Límites del texto completo (texto + unión + hashtags); se deben cumplir todos. */
  texto: readonly [Limite, ...Limite[]];
  hashtagsMinimo: number;
  hashtagsMaximo: number;
  /** Separador entre el texto y los hashtags. */
  union: string;
}

export const REGLAS_RED: Record<Red, ReglasRed> = {
  youtube: {
    texto: [
      { unidad: "puntos", maximo: 5000 },
      { unidad: "bytes", maximo: 5000 },
    ],
    hashtagsMinimo: 1,
    hashtagsMaximo: 7,
    union: "\n\n",
  },
  tiktok: {
    texto: [{ unidad: "utf16", maximo: 2200 }],
    hashtagsMinimo: 1,
    hashtagsMaximo: 5,
    union: "\n",
  },
  instagram: {
    texto: [{ unidad: "puntos", maximo: 2200 }],
    hashtagsMinimo: 1,
    hashtagsMaximo: 5,
    union: "\n\n",
  },
  facebook: {
    texto: [{ unidad: "puntos", maximo: 2200 }],
    hashtagsMinimo: 1,
    hashtagsMaximo: 6,
    union: "\n\n",
  },
};

export const TITULO_YOUTUBE: Limite = { unidad: "puntos", maximo: 100 };

/** `ep%02d-{red}-{primeros 12 del sha del video}`. */
export function claveIdempotencia(numero: number, red: Red, videoSha256: string): string {
  return `ep${String(numero).padStart(2, "0")}-${red}-${videoSha256.slice(0, 12)}`;
}
