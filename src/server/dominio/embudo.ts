/** Embudo de la fábrica: importado → aprobado → programado → publicado → medido. Puro. */
import { REDES, type Red } from "../../compartido/redes.ts";
import type { Episodio } from "../../compartido/tipos.ts";

export const ETAPAS = ["importado", "aprobado", "programado", "publicado", "medido"] as const;
export type Etapa = (typeof ETAPAS)[number];

export type ConteoEmbudo = Record<Etapa, number>;

export interface Embudo {
  /** Publicaciones (episodio × red) que llegaron al menos a cada etapa. */
  total: ConteoEmbudo;
  porRed: Record<Red, ConteoEmbudo>;
  episodios: number;
  /** Entrantes de la bandeja «Por revisar»: la etapa inicial, antes de ser episodio. */
  porRevisar: number;
}

const vacio = (): ConteoEmbudo => ({
  importado: 0,
  aprobado: 0,
  programado: 0,
  publicado: 0,
  medido: 0,
});

/** Etapas alcanzadas por una publicación; cada una incluye las anteriores. */
function etapasDe(episodio: Episodio, red: Red, medida: boolean): number {
  const { estado } = episodio.redes[red];
  if (estado === "publicado") return medida ? 5 : 4;
  if (estado === "programado") return 3;
  // Un error solo llegó a aprobado si el episodio tenía aprobación.
  if (estado === "aprobado" || (estado === "error" && episodio.aprobacion !== null)) return 2;
  return 1;
}

/** `medidas`: claves `episodio:red` con al menos una lectura de métricas. */
export function calcularEmbudo(
  episodios: readonly Episodio[],
  medidas: ReadonlySet<string>,
  porRevisar = 0,
): Embudo {
  const total = vacio();
  const porRed = Object.fromEntries(REDES.map((red) => [red, vacio()])) as Record<
    Red,
    ConteoEmbudo
  >;
  for (const episodio of episodios) {
    for (const red of REDES) {
      const alcanzadas = etapasDe(episodio, red, medidas.has(`${episodio.id}:${red}`));
      ETAPAS.slice(0, alcanzadas).forEach((etapa) => {
        total[etapa] += 1;
        porRed[red][etapa] += 1;
      });
    }
  }
  return { total, porRed, episodios: episodios.length, porRevisar };
}
