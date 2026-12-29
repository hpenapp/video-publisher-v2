import { useSyncExternalStore } from "react";

const CONSULTA = "(max-width: 767px)";

function suscribir(aviso: () => void): () => void {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
  const lista = window.matchMedia(CONSULTA);
  lista.addEventListener("change", aviso);
  return () => lista.removeEventListener("change", aviso);
}

const instantanea = (): boolean =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia(CONSULTA).matches;

/** `true` por debajo de 768 px. Sin `matchMedia` (pruebas) se considera escritorio. */
export function useEsMovil(): boolean {
  return useSyncExternalStore(suscribir, instantanea, () => false);
}
