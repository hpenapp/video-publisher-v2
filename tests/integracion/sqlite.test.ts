import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  MIGRACIONES,
  type Migracion,
  versionDeEsquema,
} from "../../src/server/almacen/migraciones.ts";
import { abrirAlmacenSqlite, EN_MEMORIA } from "../../src/server/almacen/sqlite.ts";
import { crearEpisodio } from "../apoyo/fabricas.ts";
import { crearTrabajo, probarContrato } from "./almacen.contrato.ts";

// Una migración posterior ficticia, sin sentencias.
const CON_FUTURA: Migracion[] = [
  ...MIGRACIONES,
  { version: (MIGRACIONES.at(-1)?.version ?? 0) + 1, sql: "" },
];

const temporal = () => mkdtemp(path.join(os.tmpdir(), "vp-sqlite-"));

probarContrato("SQLite", async () => {
  const carpeta = await temporal();
  const ruta = path.join(carpeta, "base.sqlite");
  let almacen = abrirAlmacenSqlite({ ruta });
  return {
    almacen,
    async reabrir() {
      await almacen.cerrar();
      almacen = abrirAlmacenSqlite({ ruta });
      return almacen;
    },
    async marcarVersionFutura() {
      await almacen.cerrar();
      await abrirAlmacenSqlite({ ruta, migraciones: CON_FUTURA }).cerrar();
    },
    async limpiar() {
      await almacen.cerrar();
      await rm(carpeta, { recursive: true, force: true });
    },
  };
});

describe("SQLite: respaldos y migraciones", () => {
  let carpeta: string;
  let ruta: string;
  beforeEach(async () => {
    carpeta = await temporal();
    ruta = path.join(carpeta, "datos", "base.sqlite");
  });
  afterEach(() => rm(carpeta, { recursive: true, force: true }));

  const respaldos = () => readdir(path.join(carpeta, "datos", "respaldos")).catch(() => []);

  it("no respalda una base nueva ni al reabrir sin migraciones pendientes", async () => {
    await abrirAlmacenSqlite({ ruta }).cerrar();
    await abrirAlmacenSqlite({ ruta }).cerrar();
    expect(await respaldos()).toEqual([]);
  });

  it("respalda con VACUUM INTO antes de migrar una base existente", async () => {
    const antes = abrirAlmacenSqlite({ ruta });
    await antes.transaccion((tx) => tx.episodios.insertar(crearEpisodio()));
    await antes.cerrar();
    await abrirAlmacenSqlite({ ruta, migraciones: CON_FUTURA }).cerrar();

    const [copia] = await respaldos();
    expect(copia).toMatch(/^antes-de-migrar-.+\.sqlite$/);
    const restaurada = abrirAlmacenSqlite({
      ruta: path.join(carpeta, "datos", "respaldos", copia as string),
    });
    expect(await restaurada.leer((tx) => tx.episodios.listar())).toEqual([crearEpisodio()]);
    await restaurada.cerrar();
  });

  it("respaldar no sobrescribe copias anteriores", async () => {
    const reloj = { ahora: () => new Date("2030-01-01T00:00:00Z") };
    const almacen = abrirAlmacenSqlite({ ruta, reloj });
    const primera = await almacen.respaldar("x");
    const segunda = await almacen.respaldar("x");
    expect(primera).not.toBe(segunda);
    expect(await respaldos()).toHaveLength(2);
    await almacen.cerrar();
  });

  it("la base en disco queda en modo WAL", async () => {
    const almacen = abrirAlmacenSqlite({ ruta });
    await almacen.transaccion((tx) => tx.ajustes.guardar("a", "1"));
    await almacen.cerrar();
    // Bytes 18 y 19 de la cabecera: 2 = WAL, 1 = diario clásico.
    expect([...(await readFile(ruta)).subarray(18, 20)]).toEqual([2, 2]);
  });

  it("las claves foráneas están activas", async () => {
    const almacen = abrirAlmacenSqlite({ ruta });
    await expect(
      almacen.transaccion((tx) => tx.trabajos.crear(crearTrabajo({ episodioId: "ep99-no" }))),
    ).rejects.toThrow(/FOREIGN KEY/);
    expect(await almacen.leer((tx) => tx.trabajos.listar())).toEqual([]);
    await almacen.cerrar();
  });

  it("en memoria no hay nada que respaldar", async () => {
    const almacen = abrirAlmacenSqlite({ ruta: EN_MEMORIA });
    expect(await almacen.respaldar("x")).toBeNull();
    await almacen.cerrar();
  });
});

/** La versión 2 que tenía `main` antes de la unión: solo la bandeja «Por revisar». */
const ENTRANTES_V2_DE_MAIN = `
CREATE TABLE entrantes (
  id TEXT PRIMARY KEY, carpeta TEXT NOT NULL UNIQUE, numero INTEGER NOT NULL, nombre TEXT NOT NULL,
  video TEXT NOT NULL, video_sha256 TEXT NOT NULL, portada TEXT NOT NULL, datos_json TEXT NOT NULL,
  fecha_propuesta TEXT NOT NULL,
  estado TEXT NOT NULL CHECK (estado IN ('por_revisar','devuelto','aceptado')),
  nota TEXT, confirmada INTEGER NOT NULL DEFAULT 1,
  creado_en TEXT NOT NULL, actualizado_en TEXT NOT NULL, resuelto_en TEXT);
INSERT INTO entrantes VALUES ('ep05-leon', '005-leon', 5, 'leon', 'out/005-leon/005-leon-v1.mp4',
  'abc', 'out/005-leon/portada.png', '{}', '2030-01-01T15:00:00.000Z', 'por_revisar', NULL, 1,
  '2030-01-01T00:00:00.000Z', '2030-01-01T00:00:00.000Z', NULL);
`;

describe("SQLite: migraciones de la unión (v2 métricas, v3 comentarios, v4 entrantes, v5 portada)", () => {
  let carpeta: string;
  let ruta: string;
  const ultima = MIGRACIONES.at(-1)?.version ?? 0;
  beforeEach(async () => {
    carpeta = await temporal();
    ruta = path.join(carpeta, "base.sqlite");
  });
  afterEach(() => rm(carpeta, { recursive: true, force: true }));

  /** Crea una base en la versión indicada con el SQL real de esas migraciones, más lo extra. */
  function crearBaseAntigua(version: number, extra = "") {
    const base = new DatabaseSync(ruta);
    for (const m of MIGRACIONES.filter((m) => m.version <= Math.min(version, 1))) base.exec(m.sql);
    base.exec(extra);
    base.prepare("UPDATE esquema SET version = ?").run(version);
    base.close();
  }

  const tablas = (base: DatabaseSync) =>
    base
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((f) => f.name as string);
  const TODAS = [
    "entrantes",
    "metricas",
    "metricas_estado",
    "avisos_enviados",
    "comentarios",
    "comentarios_estado",
  ];

  const columnasDeEntrantes = (base: DatabaseSync) =>
    base
      .prepare("PRAGMA table_info(entrantes)")
      .all()
      .map((f) => f.name as string);

  it("la versión final es la 5 y las migraciones ≥ 2 son idempotentes", () => {
    expect(ultima).toBe(5);
    const base = new DatabaseSync(EN_MEMORIA);
    const correr = (m: (typeof MIGRACIONES)[number]) => {
      base.exec(m.sql);
      m.aplicar?.(base);
    };
    for (const m of MIGRACIONES) correr(m);
    for (const m of MIGRACIONES.filter((m) => m.version >= 2)) correr(m);
    expect(tablas(base)).toEqual(expect.arrayContaining(TODAS));
    expect(columnasDeEntrantes(base).filter((c) => c === "portada_sha256")).toHaveLength(1);
    base.close();
  });

  it("desde una base v4 añade `portada_sha256` y las filas viejas quedan en null", async () => {
    const antes = abrirAlmacenSqlite({ ruta, migraciones: MIGRACIONES.slice(0, 4) });
    await antes.cerrar();
    const vieja = new DatabaseSync(ruta);
    expect(columnasDeEntrantes(vieja)).not.toContain("portada_sha256");
    vieja
      .prepare(
        `INSERT INTO entrantes (id, carpeta, numero, nombre, video, video_sha256, portada,
           datos_json, fecha_propuesta, estado, creado_en, actualizado_en)
         VALUES ('ep05-leon', '005-leon', 5, 'leon', 'v', 's', 'p', '{}', 'f', 'devuelto', 'c', 'a')`,
      )
      .run();
    vieja.close();

    const almacen = abrirAlmacenSqlite({ ruta });
    const [fila] = await almacen.leer((tx) => tx.entrantes.listar());
    expect(fila).toMatchObject({ id: "ep05-leon", portada: "p", portadaSha256: null });
    await almacen.cerrar();
  });

  it("desde una base v2 con `entrantes` (la de main): termina en la final, sin perder datos y con respaldo", async () => {
    crearBaseAntigua(2, ENTRANTES_V2_DE_MAIN);
    const almacen = abrirAlmacenSqlite({ ruta });
    const entrantes = await almacen.leer((tx) => tx.entrantes.listar());
    expect(entrantes.map((e) => e.id)).toEqual(["ep05-leon"]);
    expect(await almacen.leer((tx) => tx.metricas.historial())).toEqual([]);
    await almacen.cerrar();

    const base = new DatabaseSync(ruta);
    expect(versionDeEsquema(base)).toBe(ultima);
    expect(tablas(base)).toEqual(expect.arrayContaining(TODAS));
    base.close();
    const copias = await readdir(path.join(carpeta, "respaldos"));
    expect(copias).toHaveLength(1);
    expect(copias[0]).toMatch(/^antes-de-migrar-/);
  });

  it("desde una base v1: crea todas las tablas y conserva los episodios", async () => {
    const antes = abrirAlmacenSqlite({ ruta, migraciones: MIGRACIONES.slice(0, 1) });
    await antes.transaccion((tx) => tx.episodios.insertar(crearEpisodio()));
    await antes.cerrar();

    const almacen = abrirAlmacenSqlite({ ruta });
    expect(await almacen.leer((tx) => tx.episodios.listar())).toEqual([crearEpisodio()]);
    await almacen.cerrar();
    const base = new DatabaseSync(ruta);
    expect(versionDeEsquema(base)).toBe(ultima);
    expect(tablas(base)).toEqual(expect.arrayContaining(TODAS));
    base.close();
    expect(await readdir(path.join(carpeta, "respaldos"))).toHaveLength(1);
  });

  it("desde una base v3 de la fábrica: añade `entrantes` sin tocar lo demás", async () => {
    const antes = abrirAlmacenSqlite({ ruta, migraciones: MIGRACIONES.slice(0, 3) });
    await antes.transaccion((tx) => tx.episodios.insertar(crearEpisodio()));
    await antes.cerrar();
    const almacen = abrirAlmacenSqlite({ ruta });
    expect(await almacen.leer((tx) => tx.episodios.listar())).toEqual([crearEpisodio()]);
    expect(await almacen.leer((tx) => tx.entrantes.listar())).toEqual([]);
    await almacen.cerrar();
  });
});
