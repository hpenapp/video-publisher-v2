import type { EntranteVista } from "../api/tipos.ts";

/**
 * Texto para pegar en content-creator (o dárselo a quien lo corrija): cada devuelto con su nota y
 * qué hacer para que vuelva a «Por revisar». Solo se copia; esta app nunca escribe allá.
 */
export function textoDeCorrecciones(devueltos: readonly EntranteVista[]): string {
  if (devueltos.length === 0) return "";
  const lineas = [
    devueltos.length === 1
      ? "Hay 1 episodio devuelto desde «Por revisar» que necesita correcciones:"
      : `Hay ${devueltos.length} episodios devueltos desde «Por revisar» que necesitan correcciones:`,
    "",
  ];
  for (const e of devueltos) {
    lineas.push(
      `• Episodio ${e.numero} · carpeta out/${e.carpeta}/`,
      `  Nota: ${e.nota ?? ""}`,
      "",
    );
  }
  lineas.push(
    "Cómo corregir:",
    "1. Haz en la carpeta de cada episodio lo que pide su nota (video, portada o publicacion.md).",
    "2. Si cambias el video, guarda la versión nueva como -v2, -v3… sin borrar la anterior.",
    "3. No cambies el número ni el nombre de la carpeta.",
    "4. Al terminar, deja «- Confirmado: sí» en publicacion.md: al sincronizar volverá a «Por revisar».",
  );
  return lineas.join("\n");
}
