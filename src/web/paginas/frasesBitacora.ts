/** Frases en español para los eventos de la bitácora (v2 y v1). Todo puro. */
import { NOMBRES_RED, REDES } from "../../compartido/redes.ts";
import type { Evento } from "../api/tipos.ts";
import { listaEn } from "../estudio/refrescar.ts";

/** Eventos que escribe v2 (plan §5.2), en el orden en que se ofrecen en el filtro. */
export const EVENTOS_V2 = [
  "importacion",
  "creacion",
  "devolucion",
  "edicion",
  "aprobacion",
  "reprogramacion",
  "estado-red",
  "estado-remoto",
  "restablecimiento",
  "eliminacion",
  "simulacion",
  "subida-iniciada",
  "subida-terminada",
  "subida-interrumpida",
  "corte",
  "corte-revertido",
  "sesion",
  "reenlace",
  "comentario-respondido",
  "vinculacion-externa",
] as const;

const TITULOS: Record<(typeof EVENTOS_V2)[number], string> = {
  importacion: "Se sincronizó desde v1",
  creacion: "Se creó el episodio",
  devolucion: "Se devolvió con una nota",
  edicion: "Se editó el episodio",
  aprobacion: "Se aprobó el episodio",
  reprogramacion: "Se reprogramó el episodio",
  "estado-red": "Cambió el estado en una red",
  "estado-remoto": "Zernio informó el estado de una red",
  restablecimiento: "Se restableció una red",
  eliminacion: "Se eliminó el episodio",
  simulacion: "Se simuló una publicación",
  "subida-iniciada": "Empezó una subida",
  "subida-terminada": "Terminó una subida",
  "subida-interrumpida": "Se interrumpió una subida",
  corte: "Corte definitivo: v2 queda como única app",
  "corte-revertido": "Se revirtió el corte",
  sesion: "Inicio de sesión",
  reenlace: "Se reenlazó el video del episodio",
  "comentario-respondido": "Se respondió un comentario",
  "vinculacion-externa": "Se vinculó una publicación externa en una red",
};

const esEventoV2 = (nombre: string): nombre is (typeof EVENTOS_V2)[number] =>
  (EVENTOS_V2 as readonly string[]).includes(nombre);

/** El nombre de un evento tal como se muestra en el filtro. */
export const nombreDeEvento = (nombre: string): string =>
  esEventoV2(nombre) ? (TITULOS[nombre] ?? nombre) : `${nombre} (v1)`;

/** «Se aprobó el episodio ep03-animal-3 en YouTube». Los datos nunca se interpretan como HTML. */
export function frase(
  evento: Pick<Evento, "evento" | "origen" | "episodioId" | "red"> & { datos?: unknown },
): string {
  // Un evento de v1 con nombre conocido se dice igual que en v2; la insignia ya marca el origen.
  const titulo = esEventoV2(evento.evento) ? TITULOS[evento.evento] : null;
  const esV2 = titulo !== null;
  let base = titulo ?? `Evento «${evento.evento}» de v1`;
  let nombrarRed = evento.red !== null && evento.red !== undefined;
  const datos = (evento.datos ?? {}) as { resultado?: unknown; redes?: unknown };
  if (evento.evento === "subida-terminada" && datos.resultado === "fallido") {
    base = "Falló una subida";
  } else if (evento.evento === "subida-terminada" && datos.resultado === "incierto") {
    base = "Quedó sin confirmar una subida";
  }
  // Los títulos de v2 que ya dicen «una red» o «el episodio» no repiten la palabra al nombrarlos.
  if (esV2 && evento.red && base.endsWith("en una red")) {
    base = base.replace(/en una red$/, `en ${NOMBRES_RED[evento.red]}`);
    nombrarRed = false;
  } else if (esV2 && evento.red && base.endsWith("una red")) {
    base = base.replace(/una red$/, `la red de ${NOMBRES_RED[evento.red]}`);
    nombrarRed = false;
  }
  const dice = esV2 && base.endsWith("el episodio");
  const donde = [
    evento.episodioId ? (dice ? evento.episodioId : `del episodio ${evento.episodioId}`) : null,
    nombrarRed && evento.red ? `en ${NOMBRES_RED[evento.red]}` : null,
  ].filter((parte) => parte !== null);
  const texto = donde.length > 0 ? `${base} ${donde.join(" ")}` : base;
  // Una simulación abarca varias redes: se nombran para distinguir unas de otras.
  if (evento.evento !== "simulacion" || nombrarRed || !Array.isArray(datos.redes)) return texto;
  const redes = REDES.filter((red) => (datos.redes as unknown[]).includes(red));
  return redes.length > 0 ? `${texto} en ${listaEn(redes.map((r) => NOMBRES_RED[r]))}` : texto;
}

const ACTORES: Record<string, string> = {
  local: "esta computadora",
  lan: "la red local",
  trabajador: "la cola de subidas",
};

/** Quién lo hizo, sin los nombres internos; los de v1 quedan como vienen. */
export const nombreDeActor = (actor: string): string => ACTORES[actor] ?? actor;

/** El detalle como texto plano; si no se puede serializar, un texto de respaldo. */
export function detalleComoTexto(datos: unknown): string {
  try {
    return JSON.stringify(datos, null, 2) ?? "";
  } catch {
    return "No se pudo mostrar el detalle.";
  }
}
