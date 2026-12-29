import { z } from "zod";
import { REDES_EXTERNAS } from "./externos.ts";
import { esFechaHora } from "./fechas.ts";
import { REDES } from "./redes.ts";

export const esquemaRed = z.enum(REDES);
export const esquemaIdEpisodio = z.string().regex(/^ep\d{2,}-[a-z0-9-]+$/);
export const esquemaFechaHora = z
  .string()
  .refine(esFechaHora, "Fecha no válida: se espera AAAA-MM-DDTHH:MM:00-06:00.");

const texto = z.string().refine((valor) => valor.isWellFormed(), "Hay caracteres Unicode rotos.");
const textoNoVacio = texto.refine((valor) => valor.trim().length > 0, "No puede estar vacío.");
const ruta = textoNoVacio;
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const version = z.int().positive();
const redes = z.array(esquemaRed).min(1);

export const esquemaSesion = z.strictObject({ clave: z.string().min(1) });

export const esquemaCrearEpisodio = z.strictObject({
  video: ruta,
  portada: ruta.nullable(),
  fechaHora: esquemaFechaHora,
});

export const esquemaCambiosRed = z.strictObject({
  titulo: texto.nullable().optional(),
  texto: texto.optional(),
  hashtags: z.array(texto).optional(),
  fechaHora: esquemaFechaHora.nullable().optional(),
});

export const esquemaEditarEpisodio = z.strictObject({
  version,
  fechaHora: esquemaFechaHora.optional(),
  madeForKids: z.boolean().optional(),
  aiDisclosure: z.boolean().optional(),
  video: ruta.optional(),
  portada: ruta.nullable().optional(),
  redes: z.partialRecord(esquemaRed, esquemaCambiosRed).optional(),
});

export const esquemaAprobar = z.strictObject({ version, huella: sha256, textoDelSi: textoNoVacio });

export const esquemaMarcar = z.strictObject({
  estado: z.enum(["programado", "publicado"]),
  url: z.string().optional(),
});

export const esquemaRestablecer = z.strictObject({ confirmado: z.literal(true) });
export const esquemaEliminarEpisodio = z.strictObject({ confirmado: z.literal(true) });

export const esquemaSimular = z.strictObject({ redes, inmediato: z.boolean().optional() });

export const esquemaPublicar = z.strictObject({ redes, inmediato: z.boolean(), huella: sha256 });

/** Cabecera `Idempotency-Key`. */
export const esquemaClaveIdempotencia = z.uuid();
export const esquemaVacio = z.strictObject({});

export const esquemaAceptarEntrante = z.strictObject({ fechaHora: esquemaFechaHora });
export const esquemaAceptarLote = z.strictObject({
  ids: z.array(esquemaIdEpisodio).min(1).max(100),
});
export const esquemaDevolverEntrante = z.strictObject({
  nota: texto
    .transform((valor) => valor.trim())
    .pipe(z.string().min(1, "La nota es obligatoria.").max(2000, "La nota es demasiado larga.")),
});

const ids = z.array(esquemaIdEpisodio).min(1);
const desplazar = z.strictObject({ ids, modo: z.literal("desplazar"), dias: z.int() });
const secuencia = z.strictObject({
  ids,
  modo: z.literal("secuencia"),
  inicio: z.iso.date(),
  hora: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  cadaDias: z.int().positive(),
});

export const esquemaReprogramarSimular = z.discriminatedUnion("modo", [desplazar, secuencia]);

export const esquemaReprogramar = z.discriminatedUnion("modo", [
  desplazar.extend({ plan: z.string().min(1) }),
  secuencia.extend({ plan: z.string().min(1) }),
]);

export const esquemaDescartarAlerta = z.strictObject({ clave: z.string().min(1) });

/**
 * Responder en público exige haber confirmado en pantalla.
 * Tope único de 1000 caracteres: no hay un límite por red verificado en la documentación de Zernio
 * ni de cada red (de memoria, Instagram admite 2200 y TikTok mucho menos, pero NO se ha contrastado),
 * así que no se inventa uno por red. Si una red lo rechaza, Zernio responde 4xx «seguro» y el
 * comentario sigue sin responder; al confirmar el límite real, hay que partir este esquema por red.
 */
export const esquemaResponderComentario = z.strictObject({
  texto: z.string().trim().min(1).max(1000),
  confirmado: z.literal(true),
});
export const esquemaMarcarLeidos = z.strictObject({
  ids: z.array(z.string().min(1).max(200)).min(1).max(500).optional(),
});

export const esquemaRedExterna = z.enum(REDES_EXTERNAS);
export const esquemaSincronizarExternos = z.strictObject({ red: esquemaRedExterna.optional() });
export const esquemaVincularExterno = z.strictObject({
  episodioId: esquemaIdEpisodio,
  red: esquemaRedExterna,
  idRemoto: z.string().trim().min(1).max(200),
  url: z.string().trim().max(2048).nullable().optional(),
});

export const esquemaImportar = z.strictObject({ digest: z.string().min(1) });

export type CuerpoSesion = z.infer<typeof esquemaSesion>;
export type CuerpoAceptarEntrante = z.infer<typeof esquemaAceptarEntrante>;
export type CuerpoAceptarLote = z.infer<typeof esquemaAceptarLote>;
export type CuerpoDevolverEntrante = z.infer<typeof esquemaDevolverEntrante>;
export type CuerpoCrearEpisodio = z.infer<typeof esquemaCrearEpisodio>;
export type CambiosRed = z.infer<typeof esquemaCambiosRed>;
export type CuerpoEditarEpisodio = z.infer<typeof esquemaEditarEpisodio>;
export type CuerpoAprobar = z.infer<typeof esquemaAprobar>;
export type CuerpoMarcar = z.infer<typeof esquemaMarcar>;
export type CuerpoRestablecer = z.infer<typeof esquemaRestablecer>;
export type CuerpoEliminarEpisodio = z.infer<typeof esquemaEliminarEpisodio>;
export type CuerpoSimular = z.infer<typeof esquemaSimular>;
export type CuerpoPublicar = z.infer<typeof esquemaPublicar>;
export type CuerpoReprogramarSimular = z.infer<typeof esquemaReprogramarSimular>;
export type CuerpoReprogramar = z.infer<typeof esquemaReprogramar>;
export type CuerpoDescartarAlerta = z.infer<typeof esquemaDescartarAlerta>;
export type CuerpoResponderComentario = z.infer<typeof esquemaResponderComentario>;
export type CuerpoImportar = z.infer<typeof esquemaImportar>;
export type CuerpoSincronizarExternos = z.infer<typeof esquemaSincronizarExternos>;
export type CuerpoVincularExterno = z.infer<typeof esquemaVincularExterno>;
