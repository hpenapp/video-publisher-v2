const APP = "Centro de publicación";

const SECCIONES: Record<string, string> = {
  "": "Panel",
  revision: "Por revisar",
  estudio: "Estudio",
  actividad: "Actividad",
  conexiones: "Conexiones",
  entrar: "Entrar",
};

/** «ep12 · Estudio · Centro de publicación»: distingue pestañas e historial. */
export function tituloDe(ruta: string): string {
  const [, seccion = "", detalle] = ruta.split("/");
  const partes = [detalle ? decodificar(detalle) : null, SECCIONES[seccion], APP];
  return partes.filter(Boolean).join(" · ");
}

function decodificar(texto: string): string {
  try {
    return decodeURIComponent(texto);
  } catch {
    return texto;
  }
}
