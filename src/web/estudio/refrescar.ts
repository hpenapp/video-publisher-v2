import type { QueryClient } from "@tanstack/react-query";
import { claves } from "../api/consultas.ts";

/** Tras una acción: vuelve a pedir el episodio, la lista y los trabajos. */
export function refrescarEpisodio(cliente: QueryClient, id: string): Promise<unknown> {
  return Promise.all([
    cliente.invalidateQueries({ queryKey: claves.episodio(id) }),
    cliente.invalidateQueries({ queryKey: claves.episodios }),
    cliente.invalidateQueries({ queryKey: claves.trabajos }),
  ]);
}

/** «A, B y C». */
export function listaEn(nombres: readonly string[]): string {
  return new Intl.ListFormat("es", { style: "long", type: "conjunction" }).format(nombres);
}
