/** Adaptador SQLite del puerto `Almacen` (plan §5.1 y §5.2). Todo el SQL vive en `almacen/`. */
import { AsyncLocalStorage } from "node:async_hooks";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { Comentario, EstadoComentariosRed } from "../../compartido/comentarios.ts";
import {
  CAMPOS_METRICA,
  type EstadoMetricasRed,
  type Metricas,
  mismasMetricas,
} from "../../compartido/metricas.ts";
import { REDES, type Red } from "../../compartido/redes.ts";
import type {
  Aprobacion,
  Episodio,
  EstadoRed,
  EstadoTrabajo,
  Publicacion,
} from "../../compartido/tipos.ts";
import { ConflictoVersion, ErrorDominio } from "../dominio/errores.ts";
import type { Almacen, Entrante, Evento, Sesion, Trabajo, Tx } from "../puertos/almacen.ts";
import { type Reloj, relojSistema } from "../puertos/reloj.ts";
import { ocultarDatos } from "../seguridad/ocultar.ts";
import { MIGRACIONES, type Migracion, migrar, versionDeEsquema } from "./migraciones.ts";

export const EN_MEMORIA = ":memory:";

export interface OpcionesSqlite {
  /** Archivo de la base, o `:memory:`. */
  ruta: string;
  /** Por defecto, `respaldos/` junto a la base. */
  dirRespaldos?: string;
  reloj?: Reloj;
  /** Para `ocultar()` en la bitácora. */
  entorno?: Record<string, string | undefined>;
  migraciones?: readonly Migracion[];
}

type Fila = Record<string, unknown>;

const texto = (valor: unknown) => valor as string;
const opcional = (valor: unknown) => (valor ?? null) as string | null;

function aPublicacion(fila: Fila): Publicacion {
  return {
    red: fila.red as Red,
    titulo: opcional(fila.titulo),
    texto: texto(fila.texto),
    hashtags: JSON.parse(texto(fila.hashtags_json)) as string[],
    fechaHora: opcional(fila.fecha_hora),
    estado: fila.estado as EstadoRed,
    idempotencyKey: texto(fila.idempotency_key),
    ciclo: Number(fila.ciclo),
    idRemoto: opcional(fila.id_remoto),
    url: opcional(fila.url),
    ultimoError: opcional(fila.ultimo_error),
    nota: opcional(fila.nota),
  };
}

function aEpisodio(fila: Fila, publicaciones: Fila[]): Episodio {
  const porRed = new Map(publicaciones.map((p) => [p.red as Red, aPublicacion(p)]));
  const aprobacion = opcional(fila.aprobacion_json);
  return {
    id: texto(fila.id),
    numero: Number(fila.numero),
    version: Number(fila.version),
    video: texto(fila.video),
    videoSha256: texto(fila.video_sha256),
    portada: opcional(fila.portada),
    fechaHora: texto(fila.fecha_hora),
    madeForKids: fila.made_for_kids === 1,
    aiDisclosure: fila.ai_disclosure === 1,
    aprobacion: aprobacion === null ? null : (JSON.parse(aprobacion) as Aprobacion),
    redes: Object.fromEntries(REDES.map((red) => [red, porRed.get(red)])) as Record<
      Red,
      Publicacion
    >,
  };
}

function aTrabajo(fila: Fila): Trabajo {
  return {
    id: texto(fila.id),
    peticionId: texto(fila.peticion_id),
    peticionHash: texto(fila.peticion_hash),
    episodioId: texto(fila.episodio_id),
    red: fila.red as Red,
    ciclo: Number(fila.ciclo),
    idempotencyKey: texto(fila.idempotency_key),
    huella: texto(fila.huella),
    inmediato: fila.inmediato === 1,
    estado: fila.estado as EstadoTrabajo,
    puntoSinRetorno: fila.punto_sin_retorno === 1,
    idRemoto: opcional(fila.id_remoto),
    bytesEnviados: Number(fila.bytes_enviados),
    bytesTotal: Number(fila.bytes_total),
    error: opcional(fila.error),
    creadoEn: texto(fila.creado_en),
    iniciadoEn: opcional(fila.iniciado_en),
    terminadoEn: opcional(fila.terminado_en),
  };
}

function aEntrante(fila: Fila): Entrante {
  return {
    id: texto(fila.id),
    carpeta: texto(fila.carpeta),
    numero: Number(fila.numero),
    nombre: texto(fila.nombre),
    video: texto(fila.video),
    videoSha256: texto(fila.video_sha256),
    portada: texto(fila.portada),
    portadaSha256: opcional(fila.portada_sha256),
    datos: JSON.parse(texto(fila.datos_json)) as Entrante["datos"],
    fechaPropuesta: texto(fila.fecha_propuesta),
    estado: fila.estado as Entrante["estado"],
    nota: opcional(fila.nota),
    confirmada: fila.confirmada === 1,
    creadoEn: texto(fila.creado_en),
    actualizadoEn: texto(fila.actualizado_en),
    resueltoEn: opcional(fila.resuelto_en),
  };
}

function aComentario(fila: Fila): Comentario {
  return {
    id: texto(fila.id),
    episodioId: texto(fila.episodio_id),
    red: fila.red as Red,
    postRemoto: texto(fila.post_remoto),
    autor: texto(fila.autor),
    texto: texto(fila.texto),
    publicadoEn: texto(fila.publicado_en),
    vistoEn: texto(fila.visto_en),
    leido: fila.leido === 1,
    respondidoEn: opcional(fila.respondido_en),
    respuesta: opcional(fila.respuesta),
  };
}

const COLUMNAS_METRICA: Record<(typeof CAMPOS_METRICA)[number], string> = {
  vistas: "vistas",
  alcance: "alcance",
  impresiones: "impresiones",
  meGusta: "me_gusta",
  comentarios: "comentarios",
  compartidos: "compartidos",
  guardados: "guardados",
};

function aMetricas(fila: Fila): Metricas {
  return Object.fromEntries(
    CAMPOS_METRICA.map((campo) => {
      const valor = fila[COLUMNAS_METRICA[campo]];
      return [campo, valor === null || valor === undefined ? null : Number(valor)];
    }),
  ) as Metricas;
}

function aEvento(fila: Fila): Evento {
  return {
    id: Number(fila.id),
    ts: texto(fila.ts),
    evento: texto(fila.evento),
    origen: fila.origen as "v2" | "v1",
    claveOrigen: opcional(fila.clave_origen),
    actor: opcional(fila.actor),
    episodioId: opcional(fila.episodio_id),
    red: opcional(fila.red) as Red | null,
    datos: JSON.parse(texto(fila.datos_json)),
  };
}

/** Códigos extendidos de SQLite para clave primaria o índice único repetidos. */
function esDuplicado(error: unknown): boolean {
  const codigo = (error as { errcode?: number }).errcode;
  return codigo === 1555 || codigo === 2067;
}

function crearTx(
  base: () => DatabaseSync,
  reloj: Reloj,
  entorno: Record<string, string | undefined>,
): Tx {
  const todas = (sql: string, ...p: SQLInputValue[]) =>
    base()
      .prepare(sql)
      .all(...p) as Fila[];
  const una = (sql: string, ...p: SQLInputValue[]) =>
    (base()
      .prepare(sql)
      .get(...p) ?? null) as Fila | null;
  const ejecutar = (sql: string, ...p: SQLInputValue[]) =>
    Number(
      base()
        .prepare(sql)
        .run(...p).changes,
    );

  const contenidoDe = (e: Episodio): SQLInputValue[] => [
    e.numero,
    e.video,
    e.videoSha256,
    e.portada,
    e.fechaHora,
    Number(e.madeForKids),
    Number(e.aiDisclosure),
    e.aprobacion === null ? null : JSON.stringify(e.aprobacion),
  ];

  const guardarPublicaciones = (episodio: Episodio) => {
    for (const red of REDES) {
      const p = episodio.redes[red];
      ejecutar(
        `INSERT INTO publicaciones (episodio_id, red, titulo, texto, hashtags_json, fecha_hora,
           estado, idempotency_key, ciclo, id_remoto, url, ultimo_error, nota)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (episodio_id, red) DO UPDATE SET titulo = excluded.titulo,
           texto = excluded.texto, hashtags_json = excluded.hashtags_json,
           fecha_hora = excluded.fecha_hora, estado = excluded.estado,
           idempotency_key = excluded.idempotency_key, ciclo = excluded.ciclo,
           id_remoto = excluded.id_remoto, url = excluded.url,
           ultimo_error = excluded.ultimo_error, nota = excluded.nota`,
        episodio.id,
        red,
        p.titulo,
        p.texto,
        JSON.stringify(p.hashtags),
        p.fechaHora,
        p.estado,
        p.idempotencyKey,
        p.ciclo,
        p.idRemoto,
        p.url,
        p.ultimoError,
        p.nota,
      );
    }
  };

  const obtenerTrabajo = (id: string) => {
    const fila = una("SELECT * FROM trabajos WHERE id = ?", id);
    if (!fila) throw new ErrorDominio("no_encontrado", "No existe ese trabajo.");
    return aTrabajo(fila);
  };

  const actualizarTrabajo = (trabajo: Trabajo) => {
    ejecutar(
      `UPDATE trabajos SET estado = ?, punto_sin_retorno = ?, id_remoto = ?, bytes_enviados = ?,
         bytes_total = ?, error = ?, iniciado_en = ?, terminado_en = ? WHERE id = ?`,
      trabajo.estado,
      Number(trabajo.puntoSinRetorno),
      trabajo.idRemoto,
      trabajo.bytesEnviados,
      trabajo.bytesTotal,
      trabajo.error,
      trabajo.iniciadoEn,
      trabajo.terminadoEn,
      trabajo.id,
    );
  };

  return {
    entrantes: {
      async listar() {
        return todas("SELECT * FROM entrantes ORDER BY numero, id").map(aEntrante);
      },
      async obtener(id) {
        const fila = una("SELECT * FROM entrantes WHERE id = ?", id);
        return fila && aEntrante(fila);
      },
      async guardar(e) {
        ejecutar(
          `INSERT INTO entrantes (id, carpeta, numero, nombre, video, video_sha256, portada,
             datos_json, fecha_propuesta, estado, nota, confirmada, creado_en, actualizado_en,
             resuelto_en, portada_sha256)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT (id) DO UPDATE SET carpeta = excluded.carpeta, numero = excluded.numero,
             nombre = excluded.nombre, video = excluded.video,
             video_sha256 = excluded.video_sha256, portada = excluded.portada,
             datos_json = excluded.datos_json, fecha_propuesta = excluded.fecha_propuesta,
             estado = excluded.estado, nota = excluded.nota, confirmada = excluded.confirmada,
             actualizado_en = excluded.actualizado_en, resuelto_en = excluded.resuelto_en,
             portada_sha256 = excluded.portada_sha256`,
          e.id,
          e.carpeta,
          e.numero,
          e.nombre,
          e.video,
          e.videoSha256,
          e.portada,
          JSON.stringify(e.datos),
          e.fechaPropuesta,
          e.estado,
          e.nota,
          Number(e.confirmada),
          e.creadoEn,
          e.actualizadoEn,
          e.resueltoEn,
          e.portadaSha256,
        );
      },
      async eliminar(id) {
        ejecutar("DELETE FROM entrantes WHERE id = ?", id);
      },
    },
    episodios: {
      async listar() {
        const redes = Map.groupBy(todas("SELECT * FROM publicaciones"), (f) => f.episodio_id);
        return todas("SELECT * FROM episodios ORDER BY numero").map((fila) =>
          aEpisodio(fila, redes.get(fila.id) ?? []),
        );
      },
      async obtener(id) {
        const fila = una("SELECT * FROM episodios WHERE id = ?", id);
        if (!fila) return null;
        return aEpisodio(fila, todas("SELECT * FROM publicaciones WHERE episodio_id = ?", id));
      },
      async insertar(episodio) {
        const ahora = reloj.ahora().toISOString();
        ejecutar(
          `INSERT INTO episodios (numero, video, video_sha256, portada, fecha_hora, made_for_kids,
             ai_disclosure, aprobacion_json, id, version, creado_en, actualizado_en)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ...contenidoDe(episodio),
          episodio.id,
          episodio.version,
          ahora,
          ahora,
        );
        guardarPublicaciones(episodio);
      },
      async actualizar(episodio, versionEsperada) {
        const cambios = ejecutar(
          `UPDATE episodios SET numero = ?, video = ?, video_sha256 = ?, portada = ?,
             fecha_hora = ?, made_for_kids = ?, ai_disclosure = ?, aprobacion_json = ?,
             version = version + 1, actualizado_en = ?
           WHERE id = ? AND version = ?`,
          ...contenidoDe(episodio),
          reloj.ahora().toISOString(),
          episodio.id,
          versionEsperada,
        );
        if (cambios === 0) throw new ConflictoVersion();
        guardarPublicaciones(episodio);
        return { ...episodio, version: versionEsperada + 1 };
      },
      async eliminar(id) {
        // Primero lo que apunta al episodio (claves foráneas activas). La bitácora no se toca.
        for (const tabla of [
          "comentarios",
          "metricas",
          "metricas_estado",
          "trabajos",
          "publicaciones",
        ]) {
          ejecutar(`DELETE FROM ${tabla} WHERE episodio_id = ?`, id);
        }
        ejecutar("DELETE FROM episodios WHERE id = ?", id);
      },
    },
    trabajos: {
      async crear(t) {
        try {
          ejecutar(
            `INSERT INTO trabajos (id, peticion_id, peticion_hash, episodio_id, red, ciclo,
               idempotency_key, huella, inmediato, estado, punto_sin_retorno, id_remoto,
               bytes_enviados, bytes_total, error, creado_en, iniciado_en, terminado_en)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            t.id,
            t.peticionId,
            t.peticionHash,
            t.episodioId,
            t.red,
            t.ciclo,
            t.idempotencyKey,
            t.huella,
            Number(t.inmediato),
            t.estado,
            Number(t.puntoSinRetorno),
            t.idRemoto,
            t.bytesEnviados,
            t.bytesTotal,
            t.error,
            t.creadoEn,
            t.iniciadoEn,
            t.terminadoEn,
          );
        } catch (error) {
          if (!esDuplicado(error)) throw error;
          throw new ErrorDominio("bloqueado", "Ya existe una subida para esa red.");
        }
      },
      async porPeticion(peticionId) {
        return todas("SELECT * FROM trabajos WHERE peticion_id = ? ORDER BY red", peticionId).map(
          aTrabajo,
        );
      },
      async reclamarSiguiente(ahora) {
        const fila = una(
          "SELECT * FROM trabajos WHERE estado = 'pendiente' ORDER BY creado_en, id LIMIT 1",
        );
        if (!fila) return null;
        const trabajo: Trabajo = { ...aTrabajo(fila), estado: "en_curso", iniciadoEn: ahora };
        actualizarTrabajo(trabajo);
        return trabajo;
      },
      async actualizar(id, cambios) {
        const trabajo = { ...obtenerTrabajo(id), ...cambios };
        actualizarTrabajo(trabajo);
        return trabajo;
      },
      async abiertos(episodioId) {
        return todas(
          `SELECT * FROM trabajos WHERE estado IN ('pendiente','en_curso','incierto')
             AND (CAST(? AS TEXT) IS NULL OR episodio_id = ?) ORDER BY creado_en, id`,
          episodioId ?? null,
          episodioId ?? null,
        ).map(aTrabajo);
      },
      async listar(limite = 100) {
        return todas("SELECT * FROM trabajos ORDER BY creado_en DESC, id LIMIT ?", limite).map(
          aTrabajo,
        );
      },
    },
    bitacora: {
      async agregar(e) {
        return (
          ejecutar(
            `INSERT INTO bitacora (ts, evento, origen, clave_origen, actor, episodio_id, red,
               datos_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT (clave_origen) DO NOTHING`,
            e.ts,
            e.evento,
            e.origen,
            e.claveOrigen ?? null,
            e.actor ?? null,
            e.episodioId ?? null,
            e.red ?? null,
            JSON.stringify(ocultarDatos(e.datos ?? null, entorno)),
          ) > 0
        );
      },
      async listar({ cursor, limite = 50, episodioId, evento } = {}) {
        const filas = todas(
          `SELECT * FROM bitacora
           WHERE (CAST(? AS INTEGER) IS NULL OR id < ?)
             AND (CAST(? AS TEXT) IS NULL OR episodio_id = ?)
             AND (CAST(? AS TEXT) IS NULL OR evento = ?)
           ORDER BY id DESC LIMIT ?`,
          cursor ?? null,
          cursor ?? null,
          episodioId ?? null,
          episodioId ?? null,
          evento ?? null,
          evento ?? null,
          limite + 1,
        );
        const eventos = filas.slice(0, limite).map(aEvento);
        return {
          eventos,
          siguiente: filas.length > limite ? (eventos.at(-1)?.id ?? null) : null,
        };
      },
      async clavesOrigen() {
        const filas = todas("SELECT clave_origen FROM bitacora WHERE clave_origen IS NOT NULL");
        return new Set(filas.map((fila) => texto(fila.clave_origen)));
      },
    },
    ajustes: {
      async leer(clave) {
        return opcional(una("SELECT valor FROM ajustes WHERE clave = ?", clave)?.valor);
      },
      async guardar(clave, valor) {
        ejecutar(
          `INSERT INTO ajustes (clave, valor) VALUES (?, ?)
           ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor`,
          clave,
          valor,
        );
      },
    },
    alertas: {
      async descartadas() {
        return new Set(todas("SELECT clave FROM alertas_descartadas").map((f) => texto(f.clave)));
      },
      async descartar(clave, ts) {
        ejecutar(
          "INSERT INTO alertas_descartadas (clave, ts) VALUES (?, ?) ON CONFLICT (clave) DO NOTHING",
          clave,
          ts,
        );
      },
    },
    hashes: {
      async leer(ruta) {
        const fila = una("SELECT * FROM hashes WHERE ruta = ?", ruta);
        return (
          fila && {
            mtimeNs: texto(fila.mtime_ns),
            tamano: Number(fila.tamano),
            sha256: texto(fila.sha256),
          }
        );
      },
      async guardar(ruta, hash) {
        ejecutar(
          `INSERT INTO hashes (ruta, mtime_ns, tamano, sha256) VALUES (?, ?, ?, ?)
           ON CONFLICT (ruta) DO UPDATE SET mtime_ns = excluded.mtime_ns,
             tamano = excluded.tamano, sha256 = excluded.sha256`,
          ruta,
          hash.mtimeNs,
          hash.tamano,
          hash.sha256,
        );
      },
    },
    sesiones: {
      async crear(sesion) {
        ejecutar(
          "INSERT INTO sesiones (token_sha256, usuario, expira_en) VALUES (?, ?, ?)",
          sesion.tokenSha256,
          sesion.usuario,
          sesion.expiraEn,
        );
      },
      async obtener(tokenSha256) {
        const fila = una("SELECT * FROM sesiones WHERE token_sha256 = ?", tokenSha256);
        const sesion: Sesion | null = fila && {
          tokenSha256: texto(fila.token_sha256),
          usuario: texto(fila.usuario),
          expiraEn: texto(fila.expira_en),
        };
        return sesion;
      },
      async borrar(tokenSha256) {
        ejecutar("DELETE FROM sesiones WHERE token_sha256 = ?", tokenSha256);
      },
      async purgar(ahora) {
        ejecutar("DELETE FROM sesiones WHERE expira_en <= ?", ahora);
      },
    },
    metricas: {
      async guardar(lectura) {
        const ultima = una(
          "SELECT * FROM metricas WHERE episodio_id = ? AND red = ? ORDER BY id DESC LIMIT 1",
          lectura.episodioId,
          lectura.red,
        );
        if (ultima && mismasMetricas(aMetricas(ultima), lectura.metricas)) return false;
        ejecutar(
          `INSERT INTO metricas (episodio_id, red, leido_en, vistas, alcance, impresiones,
             me_gusta, comentarios, compartidos, guardados) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          lectura.episodioId,
          lectura.red,
          lectura.leidoEn,
          ...CAMPOS_METRICA.map((campo) => lectura.metricas[campo]),
        );
        return true;
      },
      async historial(filtro = {}) {
        const filas = todas(
          `SELECT * FROM metricas WHERE (?1 IS NULL OR episodio_id = ?1) AND (?2 IS NULL OR red = ?2)
           ORDER BY leido_en, id`,
          filtro.episodioId ?? null,
          filtro.red ?? null,
        );
        return filas.map((f) => ({
          episodioId: texto(f.episodio_id),
          red: f.red as Red,
          leidoEn: texto(f.leido_en),
          metricas: aMetricas(f),
        }));
      },
      async estados() {
        return todas("SELECT * FROM metricas_estado").map((f) => ({
          episodioId: texto(f.episodio_id),
          red: f.red as Red,
          estado: f.estado as EstadoMetricasRed["estado"],
          mensaje: opcional(f.mensaje),
          intentadoEn: texto(f.intentado_en),
        }));
      },
      async guardarEstado(estado) {
        ejecutar(
          `INSERT INTO metricas_estado (episodio_id, red, estado, mensaje, intentado_en)
           VALUES (?, ?, ?, ?, ?) ON CONFLICT (episodio_id, red) DO UPDATE SET
             estado = excluded.estado, mensaje = excluded.mensaje, intentado_en = excluded.intentado_en`,
          estado.episodioId,
          estado.red,
          estado.estado,
          estado.mensaje,
          estado.intentadoEn,
        );
      },
    },
    avisos: {
      async enviados() {
        return new Set(todas("SELECT clave FROM avisos_enviados").map((f) => texto(f.clave)));
      },
      async marcar(claves, ts) {
        for (const clave of claves) {
          ejecutar(
            "INSERT INTO avisos_enviados (clave, enviado_en) VALUES (?, ?) ON CONFLICT (clave) DO NOTHING",
            clave,
            ts,
          );
        }
      },
      async olvidar(claves) {
        for (const clave of claves) ejecutar("DELETE FROM avisos_enviados WHERE clave = ?", clave);
      },
    },
    comentarios: {
      async guardarNuevos(comentarios) {
        let nuevos = 0;
        for (const c of comentarios) {
          nuevos += ejecutar(
            `INSERT INTO comentarios (id, episodio_id, red, post_remoto, autor, texto, publicado_en,
               visto_en, leido, respondido_en, respuesta) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
             ON CONFLICT (id) DO NOTHING`,
            c.id,
            c.episodioId,
            c.red,
            c.postRemoto,
            c.autor,
            c.texto,
            c.publicadoEn,
            c.vistoEn,
            c.respondidoEn,
            c.respuesta,
          );
        }
        return nuevos;
      },
      async listar(filtro = {}) {
        return todas(
          `SELECT * FROM comentarios WHERE (?1 IS NULL OR episodio_id = ?1) AND (?2 IS NULL OR red = ?2)
             AND (?3 = 0 OR respondido_en IS NULL) ORDER BY publicado_en DESC, id`,
          filtro.episodioId ?? null,
          filtro.red ?? null,
          filtro.sinResponder ? 1 : 0,
        ).map(aComentario);
      },
      async obtener(id) {
        const fila = una("SELECT * FROM comentarios WHERE id = ?", id);
        return fila && aComentario(fila);
      },
      async marcarLeidos(ids) {
        if (ids === undefined) {
          ejecutar("UPDATE comentarios SET leido = 1 WHERE leido = 0");
          return;
        }
        for (const id of ids) ejecutar("UPDATE comentarios SET leido = 1 WHERE id = ?", id);
      },
      async marcarRespondido(id, ts, respuesta) {
        return (
          ejecutar(
            `UPDATE comentarios SET respondido_en = ?, respuesta = ?, leido = 1
             WHERE id = ? AND respondido_en IS NULL`,
            ts,
            respuesta,
            id,
          ) > 0
        );
      },
      async contarNoLeidos() {
        return Number(una("SELECT COUNT(*) AS n FROM comentarios WHERE leido = 0")?.n ?? 0);
      },
      async estados() {
        return todas("SELECT * FROM comentarios_estado ORDER BY red").map(
          (f) =>
            ({
              red: f.red as Red,
              estado: f.estado,
              mensaje: opcional(f.mensaje),
              intentadoEn: texto(f.intentado_en),
            }) as EstadoComentariosRed,
        );
      },
      async guardarEstado(estado) {
        ejecutar(
          `INSERT INTO comentarios_estado (red, estado, mensaje, intentado_en) VALUES (?, ?, ?, ?)
           ON CONFLICT (red) DO UPDATE SET estado = excluded.estado, mensaje = excluded.mensaje,
             intentado_en = excluded.intentado_en`,
          estado.red,
          estado.estado,
          estado.mensaje,
          estado.intentadoEn,
        );
      },
    },
    importacion: {
      async base() {
        const filas = todas("SELECT * FROM importacion_base");
        return new Map(filas.map((f) => [texto(f.unidad), texto(f.digest)]));
      },
      async guardarBase(unidad, digest) {
        ejecutar(
          `INSERT INTO importacion_base (unidad, digest) VALUES (?, ?)
           ON CONFLICT (unidad) DO UPDATE SET digest = excluded.digest`,
          unidad,
          digest,
        );
      },
    },
  };
}

export function abrirAlmacenSqlite(opciones: OpcionesSqlite): Almacen {
  const { ruta, reloj = relojSistema, entorno = {}, migraciones = MIGRACIONES } = opciones;
  const enMemoria = ruta === EN_MEMORIA;
  const dirRespaldos = opciones.dirRespaldos ?? path.join(path.dirname(ruta), "respaldos");
  if (!enMemoria) mkdirSync(path.dirname(ruta), { recursive: true });
  const base = new DatabaseSync(ruta);

  const copiar = (etiqueta: string): string | null => {
    if (enMemoria) return null;
    mkdirSync(dirRespaldos, { recursive: true });
    const marca = reloj.ahora().toISOString().replaceAll(":", "-");
    let destino = path.join(dirRespaldos, `${etiqueta}-${marca}.sqlite`);
    for (let n = 2; existsSync(destino); n += 1) {
      destino = path.join(dirRespaldos, `${etiqueta}-${marca}-${n}.sqlite`);
    }
    base.prepare("VACUUM INTO ?").run(destino);
    return destino;
  };

  try {
    base.exec("PRAGMA busy_timeout = 5000");
    // Se comprueba antes de escribir nada: una base más nueva no se toca.
    if (versionDeEsquema(base) <= (migraciones.at(-1)?.version ?? 0)) {
      base.exec("PRAGMA journal_mode = WAL");
      base.exec("PRAGMA foreign_keys = ON");
      base.exec("PRAGMA synchronous = FULL");
    }
    migrar(base, migraciones, () => copiar("antes-de-migrar"));
  } catch (error) {
    base.close();
    throw error;
  }

  // Una sola conexión: sin esta fila, dos operaciones asíncronas compartirían transacción.
  let fila: Promise<unknown> = Promise.resolve();
  const dentro = new AsyncLocalStorage<boolean>();
  function enFila<T>(operacion: () => Promise<T>): Promise<T> {
    if (dentro.getStore()) {
      return Promise.reject(new Error("No se puede anidar una operación del almacén en otra."));
    }
    const resultado = fila.then(operacion);
    fila = resultado.catch(() => {});
    return resultado;
  }

  async function conTx<T>(inicio: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
    let abierta = true;
    const conexion = () => {
      if (!abierta) throw new Error("La transacción ya terminó.");
      return base;
    };
    base.exec(inicio);
    try {
      const valor = await dentro.run(true, () => fn(crearTx(conexion, reloj, entorno)));
      base.exec("COMMIT");
      return valor;
    } catch (error) {
      if (base.isTransaction) base.exec("ROLLBACK");
      throw error;
    } finally {
      abierta = false;
    }
  }

  return {
    leer: (fn) =>
      enFila(async () => {
        base.exec("PRAGMA query_only = ON");
        try {
          return await conTx("BEGIN", fn);
        } finally {
          base.exec("PRAGMA query_only = OFF");
        }
      }),
    transaccion: (fn) => enFila(() => conTx("BEGIN IMMEDIATE", fn)),
    respaldar: (etiqueta) => enFila(async () => copiar(etiqueta)),
    cerrar: () =>
      enFila(async () => {
        if (base.isOpen) base.close();
      }),
  };
}
