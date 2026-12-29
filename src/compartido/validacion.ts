import { contar, textoCompleto } from "./contadores.ts";
import { esFechaHora } from "./fechas.ts";
import { NOMBRES_RED, REDES, REGLAS_RED, type Red } from "./redes.ts";
import type { Episodio, Problema, Publicacion } from "./tipos.ts";

const PATRON_HASHTAG = /^#[\p{L}\p{N}_]+$/u;
const PATRON_EDITORIAL =
  /suscr[ií]bete|suscr[ií]banse|dale (like|me gusta)|den like|s[ií]guenos|s[ií]gueme|comenta(?![\p{L}\p{N}_])|comenten|comparte(?![\p{L}\p{N}_])|compartan|activa la campan|debemos cuidar/iu;

const NOMBRES_UNIDAD = { puntos: "caracteres", utf16: "unidades UTF-16", bytes: "bytes" } as const;

function validarRed(publicacion: Publicacion, red: Red): Problema[] {
  const problemas: Problema[] = [];
  const nombre = NOMBRES_RED[red];
  const error = (campo: string, codigo: string, mensaje: string) =>
    problemas.push({ red, campo, codigo, mensaje: `${nombre}: ${mensaje}`, nivel: "error" });
  const { titulo, texto, hashtags, fechaHora } = publicacion;
  const reglas = REGLAS_RED[red];

  if (![titulo ?? "", texto, ...hashtags].every((valor) => valor.isWellFormed())) {
    error("texto", "unicode_invalido", "hay caracteres Unicode incompletos.");
  }

  if (red === "youtube") {
    if (!titulo?.trim()) {
      error("titulo", "titulo_vacio", "falta el título.");
    } else {
      const conteo = contar(red, "titulo", titulo);
      if (conteo.excede) {
        error("titulo", "titulo_largo", `el título supera los ${conteo.maximo} caracteres.`);
      }
      if (/[<>]/.test(titulo)) {
        error("titulo", "titulo_simbolos", "el título no puede contener «<» ni «>».");
      }
    }
  } else if (titulo !== null) {
    error("titulo", "titulo_no_permitido", "esta red no lleva título.");
  }

  if (!texto.trim()) error("texto", "texto_vacio", "falta el texto.");
  if (texto.includes("#")) {
    error("texto", "texto_con_hashtag", "los hashtags van en su propio campo, no en el texto.");
  }

  const conteo = contar(red, "texto", textoCompleto(red, texto, hashtags));
  if (conteo.excede) {
    error(
      "texto",
      "texto_largo",
      `el texto con hashtags usa ${conteo.usados} de ${conteo.maximo} ${NOMBRES_UNIDAD[conteo.unidad]}.`,
    );
  }

  if (hashtags.length < reglas.hashtagsMinimo || hashtags.length > reglas.hashtagsMaximo) {
    error(
      "hashtags",
      "hashtags_cantidad",
      `se requieren de ${reglas.hashtagsMinimo} a ${reglas.hashtagsMaximo} hashtags.`,
    );
  }
  if (hashtags.some((hashtag) => !PATRON_HASHTAG.test(hashtag))) {
    error(
      "hashtags",
      "hashtag_invalido",
      "cada hashtag empieza con «#» y solo lleva letras, números o «_».",
    );
  }
  if (new Set(hashtags.map((hashtag) => hashtag.toLocaleLowerCase("es"))).size < hashtags.length) {
    error("hashtags", "hashtag_repetido", "hay hashtags repetidos.");
  }

  if (PATRON_EDITORIAL.test(`${titulo ?? ""}\n${texto}`)) {
    error(
      "texto",
      "regla_editorial",
      "el texto o el título piden interacción o dan lecciones (regla editorial).",
    );
  }

  if (fechaHora !== null && !esFechaHora(fechaHora)) {
    error("fechaHora", "fecha_invalida", "la fecha no es válida.");
  }
  return problemas;
}

export function validarEpisodio(episodio: Episodio): Problema[] {
  const problemas: Problema[] = [];
  if (!esFechaHora(episodio.fechaHora)) {
    problemas.push({
      campo: "fechaHora",
      codigo: "fecha_invalida",
      mensaje: "La fecha del episodio no es válida.",
      nivel: "error",
    });
  }
  if (!episodio.madeForKids) {
    problemas.push({
      campo: "madeForKids",
      codigo: "no_para_ninos",
      mensaje: "El episodio no está marcado como contenido para niños.",
      nivel: "aviso",
    });
  }
  if (!episodio.aiDisclosure) {
    problemas.push({
      campo: "aiDisclosure",
      codigo: "sin_aviso_ia",
      mensaje: "El episodio no declara el uso de inteligencia artificial.",
      nivel: "aviso",
    });
  }
  for (const red of REDES) problemas.push(...validarRed(episodio.redes[red], red));
  return problemas;
}
