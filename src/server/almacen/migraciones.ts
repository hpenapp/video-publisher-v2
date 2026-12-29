/** Migraciones en orden (plan §5.2). SQL portable: JSON y fechas en TEXT, booleanos 0/1. */
import type { DatabaseSync } from "node:sqlite";

export interface Migracion {
  version: number;
  sql: string;
  /** Para lo que SQL no hace solo (p. ej. `ADD COLUMN` si falta). Corre en la misma transacción. */
  aplicar?: (base: DatabaseSync) => void;
}

function tieneColumna(base: DatabaseSync, tabla: string, columna: string): boolean {
  return base
    .prepare(`PRAGMA table_info(${tabla})`)
    .all()
    .some((fila) => fila.name === columna);
}

export const MIGRACIONES: readonly Migracion[] = [
  {
    version: 1,
    sql: `
CREATE TABLE esquema (version INTEGER NOT NULL);
INSERT INTO esquema (version) VALUES (0);
CREATE TABLE ajustes (clave TEXT PRIMARY KEY, valor TEXT NOT NULL);
CREATE TABLE episodios (
  id TEXT PRIMARY KEY, numero INTEGER NOT NULL UNIQUE, version INTEGER NOT NULL DEFAULT 1,
  video TEXT NOT NULL, video_sha256 TEXT NOT NULL, portada TEXT, fecha_hora TEXT NOT NULL,
  made_for_kids INTEGER NOT NULL, ai_disclosure INTEGER NOT NULL,
  aprobacion_json TEXT, creado_en TEXT NOT NULL, actualizado_en TEXT NOT NULL);
CREATE TABLE publicaciones (
  episodio_id TEXT NOT NULL REFERENCES episodios(id), red TEXT NOT NULL,
  titulo TEXT, texto TEXT NOT NULL, hashtags_json TEXT NOT NULL, fecha_hora TEXT,
  estado TEXT NOT NULL CHECK (estado IN ('borrador','aprobado','programado','publicado','error')),
  idempotency_key TEXT NOT NULL, ciclo INTEGER NOT NULL DEFAULT 1,
  id_remoto TEXT, url TEXT, ultimo_error TEXT, nota TEXT,
  PRIMARY KEY (episodio_id, red));
CREATE TABLE trabajos (
  id TEXT PRIMARY KEY, peticion_id TEXT NOT NULL, peticion_hash TEXT NOT NULL,
  episodio_id TEXT NOT NULL REFERENCES episodios(id), red TEXT NOT NULL, ciclo INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL, huella TEXT NOT NULL, inmediato INTEGER NOT NULL,
  estado TEXT NOT NULL CHECK (estado IN ('pendiente','en_curso','exito','fallido','incierto','descartado')),
  punto_sin_retorno INTEGER NOT NULL DEFAULT 0, id_remoto TEXT,
  bytes_enviados INTEGER NOT NULL DEFAULT 0, bytes_total INTEGER NOT NULL DEFAULT 0, error TEXT,
  creado_en TEXT NOT NULL, iniciado_en TEXT, terminado_en TEXT,
  UNIQUE (peticion_id, red));
CREATE UNIQUE INDEX trabajo_unico ON trabajos (episodio_id, red, ciclo)
  WHERE estado IN ('pendiente','en_curso','incierto','exito');
CREATE TABLE bitacora (
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, evento TEXT NOT NULL,
  origen TEXT NOT NULL CHECK (origen IN ('v2','v1')), clave_origen TEXT UNIQUE,
  actor TEXT, episodio_id TEXT, red TEXT, datos_json TEXT NOT NULL);
CREATE TABLE alertas_descartadas (clave TEXT PRIMARY KEY, ts TEXT NOT NULL);
CREATE TABLE hashes (ruta TEXT PRIMARY KEY, mtime_ns TEXT NOT NULL, tamano INTEGER NOT NULL, sha256 TEXT NOT NULL);
CREATE TABLE sesiones (token_sha256 TEXT PRIMARY KEY, usuario TEXT NOT NULL, expira_en TEXT NOT NULL);
CREATE TABLE importacion_base (unidad TEXT PRIMARY KEY, digest TEXT NOT NULL);
`,
  },
  {
    // Métricas (fábrica de shorts). Idempotente: una base de `main` en versión 2 (con `entrantes`)
    // se salta esta migración y la recupera en la 3.
    version: 2,
    sql: `
CREATE TABLE IF NOT EXISTS metricas (
  id INTEGER PRIMARY KEY, episodio_id TEXT NOT NULL REFERENCES episodios(id),
  red TEXT NOT NULL, leido_en TEXT NOT NULL,
  vistas INTEGER, alcance INTEGER, impresiones INTEGER, me_gusta INTEGER,
  comentarios INTEGER, compartidos INTEGER, guardados INTEGER);
CREATE INDEX IF NOT EXISTS metricas_por_episodio ON metricas (episodio_id, red, leido_en);
CREATE TABLE IF NOT EXISTS metricas_estado (
  episodio_id TEXT NOT NULL REFERENCES episodios(id), red TEXT NOT NULL,
  estado TEXT NOT NULL CHECK (estado IN ('ok','pendiente','sin_permiso','error')),
  mensaje TEXT, intentado_en TEXT NOT NULL,
  PRIMARY KEY (episodio_id, red));
`,
  },
  {
    // Avisos y comentarios. Repite las métricas (IF NOT EXISTS) para las bases que ya estaban en
    // la versión 2 de la bandeja «Por revisar» y nunca recibieron la 2 de métricas.
    version: 3,
    sql: `
CREATE TABLE IF NOT EXISTS metricas (
  id INTEGER PRIMARY KEY, episodio_id TEXT NOT NULL REFERENCES episodios(id),
  red TEXT NOT NULL, leido_en TEXT NOT NULL,
  vistas INTEGER, alcance INTEGER, impresiones INTEGER, me_gusta INTEGER,
  comentarios INTEGER, compartidos INTEGER, guardados INTEGER);
CREATE INDEX IF NOT EXISTS metricas_por_episodio ON metricas (episodio_id, red, leido_en);
CREATE TABLE IF NOT EXISTS metricas_estado (
  episodio_id TEXT NOT NULL REFERENCES episodios(id), red TEXT NOT NULL,
  estado TEXT NOT NULL CHECK (estado IN ('ok','pendiente','sin_permiso','error')),
  mensaje TEXT, intentado_en TEXT NOT NULL,
  PRIMARY KEY (episodio_id, red));
CREATE TABLE IF NOT EXISTS avisos_enviados (clave TEXT PRIMARY KEY, enviado_en TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS comentarios (
  id TEXT PRIMARY KEY, episodio_id TEXT NOT NULL REFERENCES episodios(id),
  red TEXT NOT NULL, post_remoto TEXT NOT NULL, autor TEXT NOT NULL, texto TEXT NOT NULL,
  publicado_en TEXT NOT NULL, visto_en TEXT NOT NULL,
  leido INTEGER NOT NULL DEFAULT 0 CHECK (leido IN (0,1)),
  respondido_en TEXT, respuesta TEXT);
CREATE INDEX IF NOT EXISTS comentarios_por_episodio ON comentarios (episodio_id, red, publicado_en);
CREATE TABLE IF NOT EXISTS comentarios_estado (
  red TEXT PRIMARY KEY,
  estado TEXT NOT NULL CHECK (estado IN ('ok','limitacion','sin_permiso','error')),
  mensaje TEXT, intentado_en TEXT NOT NULL);
`,
  },
  {
    // Bandeja «Por revisar». En `main` era la versión 2; aquí es la 4 e idempotente.
    version: 4,
    sql: `
CREATE TABLE IF NOT EXISTS entrantes (
  id TEXT PRIMARY KEY, carpeta TEXT NOT NULL UNIQUE, numero INTEGER NOT NULL, nombre TEXT NOT NULL,
  video TEXT NOT NULL, video_sha256 TEXT NOT NULL, portada TEXT NOT NULL, datos_json TEXT NOT NULL,
  fecha_propuesta TEXT NOT NULL,
  estado TEXT NOT NULL CHECK (estado IN ('por_revisar','devuelto','aceptado')),
  nota TEXT, confirmada INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL, actualizado_en TEXT NOT NULL, resuelto_en TEXT);
`,
  },
  {
    // Huella de la portada en la bandeja; las filas anteriores quedan en NULL.
    version: 5,
    sql: "",
    aplicar: (base) => {
      if (!tieneColumna(base, "entrantes", "portada_sha256")) {
        base.exec("ALTER TABLE entrantes ADD COLUMN portada_sha256 TEXT");
      }
    },
  },
];

/** 0 = base nueva. */
export function versionDeEsquema(base: DatabaseSync): number {
  const tabla = base
    .prepare("SELECT 1 AS hay FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get("esquema");
  if (!tabla) return 0;
  const fila = base.prepare("SELECT version FROM esquema").get();
  return Number(fila?.version ?? 0);
}

/**
 * Aplica lo pendiente, cada migración en su transacción. Aborta ante una versión futura y
 * respalda antes de tocar una base que ya existía.
 */
export function migrar(
  base: DatabaseSync,
  migraciones: readonly Migracion[],
  respaldar: () => void,
): void {
  const actual = versionDeEsquema(base);
  const conocida = migraciones.at(-1)?.version ?? 0;
  if (actual > conocida) {
    throw new Error(
      `La base es de la versión ${actual} y esta aplicación solo conoce la ${conocida}. Actualiza la aplicación.`,
    );
  }
  const pendientes = migraciones.filter((migracion) => migracion.version > actual);
  if (actual > 0 && pendientes.length > 0) respaldar();
  for (const { version, sql, aplicar } of pendientes) {
    base.exec("BEGIN IMMEDIATE");
    try {
      base.exec(sql);
      aplicar?.(base);
      base.prepare("UPDATE esquema SET version = ?").run(version);
      base.exec("COMMIT");
    } catch (error) {
      base.exec("ROLLBACK");
      throw error;
    }
  }
}
