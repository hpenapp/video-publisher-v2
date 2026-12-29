/** `publicacion.md` sintético con el formato de content-creator. */
export function publicacionMd(
  numero: number,
  { vinietas = ["- Confirmado: sí"] }: { vinietas?: readonly string[] } = {},
): string {
  const red = (nombre: string) =>
    `## ${nombre}\n\n**Texto:**\n\nTexto de ${nombre}.\nOtra línea.\n\n**Hashtags:** #PioExplora #niños\n`;
  return [
    `# ${String(numero).padStart(3, "0")} · Animal ficticio — publicación`,
    ...vinietas,
    "- Contenido para niños: sí (creado para niños)",
    "- Etiqueta de IA: no",
    "",
    "## YouTube",
    "",
    "**Título:** ¿Qué hace este animal? 🦁",
    "",
    "**Descripción:**",
    "",
    "Primer párrafo.",
    "",
    "Segundo párrafo.",
    "",
    "**Hashtags:** #PioExplora #Shorts",
    "",
    red("Facebook"),
    red("Instagram"),
    red("TikTok"),
  ].join("\n");
}
