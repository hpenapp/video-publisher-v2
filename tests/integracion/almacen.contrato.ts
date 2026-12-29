/** Batería de contrato del puerto `Almacen`; la reutilizará el futuro adaptador PostgreSQL. */
import { setTimeout as esperar } from "node:timers/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Almacen, Trabajo, Tx } from "../../src/server/puertos/almacen.ts";
import { AHORA, conAprobacion, crearEntrante, crearEpisodio } from "../apoyo/fabricas.ts";

export interface Banco {
  almacen: Almacen;
  /** Cierra y vuelve a abrir la misma base. */
  reabrir(): Promise<Almacen>;
  /** Deja la base marcada con un esquema posterior al conocido y la cierra. */
  marcarVersionFutura(): Promise<void>;
  limpiar(): Promise<void>;
}

export function crearTrabajo(cambios: Partial<Trabajo> = {}): Trabajo {
  return {
    id: "t1",
    peticionId: "p1",
    peticionHash: "h",
    episodioId: "ep01-prueba",
    red: "youtube",
    ciclo: 1,
    idempotencyKey: "ep01-youtube-aaaaaaaaaaaa",
    huella: "c".repeat(64),
    inmediato: false,
    estado: "pendiente",
    puntoSinRetorno: false,
    idRemoto: null,
    bytesEnviados: 0,
    bytesTotal: 100,
    error: null,
    creadoEn: AHORA.toISOString(),
    iniciadoEn: null,
    terminadoEn: null,
    ...cambios,
  };
}

const EPISODIO = crearEpisodio({
  aprobacion: conAprobacion("d".repeat(64)),
  redes: {
    youtube: { idRemoto: "abc", url: "https://ejemplo.invalid/v", nota: "ñandú 🦁" },
    tiktok: { fechaHora: "2030-02-01T10:00:00-06:00" },
  },
});

export function probarContrato(nombre: string, fabrica: () => Promise<Banco>): void {
  describe(`contrato del almacén: ${nombre}`, () => {
    let banco: Banco;
    let almacen: Almacen;
    beforeEach(async () => {
      banco = await fabrica();
      almacen = banco.almacen;
    });
    afterEach(() => banco.limpiar());

    const escribir = <T>(fn: (tx: Tx) => Promise<T>) => almacen.transaccion(fn);
    const sembrar = () => escribir((tx) => tx.episodios.insertar(EPISODIO));
    const listar = () => almacen.leer((tx) => tx.episodios.listar());

    it("guarda y devuelve episodios idénticos, ordenados por número", async () => {
      const segundo = crearEpisodio({ numero: 2, portada: null, madeForKids: false });
      await escribir(async (tx) => {
        await tx.episodios.insertar(segundo);
        await tx.episodios.insertar(EPISODIO);
      });
      expect(await listar()).toEqual([EPISODIO, segundo]);
      expect(await almacen.leer((tx) => tx.episodios.obtener(segundo.id))).toEqual(segundo);
      expect(await almacen.leer((tx) => tx.episodios.obtener("ep99-no"))).toBeNull();
    });

    it("actualiza subiendo la versión y rechaza una versión vieja", async () => {
      await sembrar();
      const nuevo = { ...EPISODIO, fechaHora: "2030-03-01T10:00:00-06:00", aprobacion: null };
      const guardado = await escribir((tx) => tx.episodios.actualizar(nuevo, 1));
      expect(guardado.version).toBe(2);
      expect(await listar()).toEqual([guardado]);
      await expect(escribir((tx) => tx.episodios.actualizar(EPISODIO, 1))).rejects.toMatchObject({
        name: "ConflictoVersion",
        codigo: "version_obsoleta",
      });
      expect(await listar()).toEqual([guardado]);
    });

    it("revierte todo ante una excepción", async () => {
      await expect(
        escribir(async (tx) => {
          await tx.episodios.insertar(EPISODIO);
          await tx.ajustes.guardar("modo", "independiente");
          throw new Error("a propósito");
        }),
      ).rejects.toThrow("a propósito");
      expect(await listar()).toEqual([]);
      expect(await almacen.leer((tx) => tx.ajustes.leer("modo"))).toBeNull();
    });

    it("no mezcla dos transacciones asíncronas simultáneas", async () => {
      const orden: string[] = [];
      const primera = escribir(async (tx) => {
        orden.push("a1");
        await tx.ajustes.guardar("a", "1");
        await esperar(20);
        orden.push("a2");
        throw new Error("revierte la primera");
      });
      const segunda = escribir(async (tx) => {
        orden.push("b");
        await tx.ajustes.guardar("b", "1");
      });
      const [a, b] = await Promise.allSettled([primera, segunda]);
      expect([a.status, b.status]).toEqual(["rejected", "fulfilled"]);
      expect(orden).toEqual(["a1", "a2", "b"]);
      const valores = await almacen.leer(async (tx) => [
        await tx.ajustes.leer("a"),
        await tx.ajustes.leer("b"),
      ]);
      expect(valores).toEqual([null, "1"]);
    });

    it("una lectura concurrente no ve datos sin confirmar", async () => {
      const escritura = escribir(async (tx) => {
        await tx.episodios.insertar(EPISODIO);
        await esperar(20);
        throw new Error("no se confirma");
      });
      const lectura = listar();
      await expect(escritura).rejects.toThrow();
      expect(await lectura).toEqual([]);
    });

    it("no deja escribir en una lectura, anidar ni usar la transacción después", async () => {
      await expect(almacen.leer((tx) => tx.ajustes.guardar("a", "1"))).rejects.toThrow();
      await expect(escribir(() => listar())).rejects.toThrow("anidar");
      const tx = await escribir(async (abierta) => abierta);
      await expect(tx.ajustes.guardar("a", "1")).rejects.toThrow("terminó");
      expect(await almacen.leer((t) => t.ajustes.leer("a"))).toBeNull();
    });

    it("impide dos trabajos vivos para el mismo episodio, red y ciclo", async () => {
      await sembrar();
      await escribir((tx) => tx.trabajos.crear(crearTrabajo()));
      const repetido = (id: string, cambios: Partial<Trabajo> = {}) =>
        escribir((tx) => tx.trabajos.crear(crearTrabajo({ id, peticionId: id, ...cambios })));

      for (const estado of ["pendiente", "en_curso", "incierto", "exito"] as const) {
        await escribir((tx) => tx.trabajos.actualizar("t1", { estado }));
        await expect(repetido("t2")).rejects.toMatchObject({ codigo: "bloqueado" });
      }
      await escribir((tx) => tx.trabajos.actualizar("t1", { estado: "fallido" }));
      await repetido("t2");
      await escribir((tx) => tx.trabajos.actualizar("t2", { estado: "descartado" }));
      await repetido("t3");
      await repetido("t4", { ciclo: 2 });
      await repetido("t5", { red: "facebook" });
    });

    it("reclama el pendiente más antiguo, lista abiertos y agrupa por petición", async () => {
      await sembrar();
      const viejo = crearTrabajo({ id: "viejo", creadoEn: "2030-01-01T00:00:00.000Z" });
      const nuevo = crearTrabajo({ id: "nuevo", red: "facebook" });
      await escribir(async (tx) => {
        await tx.trabajos.crear(nuevo);
        await tx.trabajos.crear(viejo);
      });
      const reclamar = () => escribir((tx) => tx.trabajos.reclamarSiguiente(AHORA.toISOString()));
      expect(await reclamar()).toEqual({
        ...viejo,
        estado: "en_curso",
        iniciadoEn: AHORA.toISOString(),
      });
      expect((await reclamar())?.id).toBe("nuevo");
      expect(await reclamar()).toBeNull();

      const cambios = {
        estado: "exito" as const,
        puntoSinRetorno: true,
        idRemoto: "r",
        bytesEnviados: 100,
        terminadoEn: AHORA.toISOString(),
      };
      await escribir((tx) => tx.trabajos.actualizar("viejo", cambios));
      await almacen.leer(async (tx) => {
        expect((await tx.trabajos.abiertos()).map((t) => t.id)).toEqual(["nuevo"]);
        expect(await tx.trabajos.abiertos("ep02-otro")).toEqual([]);
        expect(await tx.trabajos.porPeticion("p1")).toHaveLength(2);
        expect((await tx.trabajos.listar(1)).map((t) => t.id)).toEqual(["nuevo"]);
        expect((await tx.trabajos.listar()).at(-1)).toMatchObject(cambios);
      });
      await expect(escribir((tx) => tx.trabajos.actualizar("no", {}))).rejects.toMatchObject({
        codigo: "no_encontrado",
      });
    });

    it("la bitácora pagina, filtra, no repite claves de origen y oculta secretos", async () => {
      await escribir(async (tx) => {
        for (let n = 1; n <= 5; n += 1) {
          await tx.bitacora.agregar({
            ts: AHORA.toISOString(),
            evento: n % 2 ? "edicion" : "aprobacion",
            origen: "v2",
            episodioId: n > 3 ? "ep02" : "ep01",
            datos: { n, access_token: "abc123secreto" },
          });
        }
        const linea = {
          ts: "t",
          evento: "creacion",
          origen: "v1" as const,
          claveOrigen: "k:1",
          datos: {},
        };
        expect(await tx.bitacora.agregar(linea)).toBe(true);
        expect(await tx.bitacora.agregar(linea)).toBe(false);
      });
      await almacen.leer(async (tx) => {
        const primera = await tx.bitacora.listar({ limite: 4 });
        expect(primera.eventos).toHaveLength(4);
        const segunda = await tx.bitacora.listar({
          limite: 4,
          cursor: primera.siguiente as number,
        });
        expect(segunda.eventos).toHaveLength(2);
        expect(segunda.siguiente).toBeNull();
        expect((await tx.bitacora.listar({ episodioId: "ep02" })).eventos).toHaveLength(2);
        expect((await tx.bitacora.listar({ evento: "aprobacion" })).eventos).toHaveLength(2);
        expect(segunda.eventos.at(-1)?.datos).toEqual({ n: 1, access_token: "***" });
        expect(await tx.bitacora.clavesOrigen()).toEqual(new Set(["k:1"]));
      });
    });

    it("ajustes, alertas, hashes, sesiones y base de importación", async () => {
      const hash = { mtimeNs: "1893456000123456789", tamano: 5_000_000_000, sha256: "e" };
      await escribir(async (tx) => {
        await tx.ajustes.guardar("modo", "convivencia");
        await tx.ajustes.guardar("modo", "independiente");
        await tx.alertas.descartar("c", "t");
        await tx.alertas.descartar("c", "t");
        await tx.hashes.guardar("projects/a.mp4", { ...hash, sha256: "antes" });
        await tx.hashes.guardar("projects/a.mp4", hash);
        await tx.sesiones.crear({ tokenSha256: "a", usuario: "u", expiraEn: "2030-01-01" });
        await tx.sesiones.crear({ tokenSha256: "b", usuario: "u", expiraEn: "2031-01-01" });
        await tx.sesiones.crear({ tokenSha256: "c", usuario: "u", expiraEn: "2031-01-01" });
        await tx.sesiones.purgar("2030-06-01");
        await tx.sesiones.borrar("c");
        await tx.importacion.guardarBase("u", "1");
        await tx.importacion.guardarBase("u", "2");
      });
      await almacen.leer(async (tx) => {
        expect(await tx.ajustes.leer("modo")).toBe("independiente");
        expect(await tx.alertas.descartadas()).toEqual(new Set(["c"]));
        expect(await tx.hashes.leer("projects/a.mp4")).toEqual(hash);
        expect(await tx.hashes.leer("no")).toBeNull();
        expect(await tx.sesiones.obtener("a")).toBeNull();
        expect(await tx.sesiones.obtener("b")).toMatchObject({ usuario: "u" });
        expect(await tx.sesiones.obtener("c")).toBeNull();
        expect(await tx.importacion.base()).toEqual(new Map([["u", "2"]]));
      });
    });

    it("entrantes: crea, devuelve, acepta, retira y persiste", async () => {
      const nuevo = crearEntrante({ numero: 7 });
      const otro = crearEntrante({ numero: 3 });
      await almacen.transaccion(async (tx) => {
        await tx.entrantes.guardar(nuevo);
        await tx.entrantes.guardar(otro);
      });
      expect(await almacen.leer((tx) => tx.entrantes.listar())).toEqual([otro, nuevo]);

      const devuelto = { ...nuevo, estado: "devuelto" as const, nota: "Falta el final." };
      await almacen.transaccion((tx) => tx.entrantes.guardar(devuelto));
      almacen = await banco.reabrir();
      expect(await almacen.leer((tx) => tx.entrantes.obtener(nuevo.id))).toEqual(devuelto);

      const aceptado = { ...otro, estado: "aceptado" as const, resueltoEn: AHORA.toISOString() };
      await almacen.transaccion(async (tx) => {
        await tx.entrantes.guardar(aceptado);
        await tx.entrantes.eliminar(nuevo.id);
      });
      expect(await almacen.leer((tx) => tx.entrantes.listar())).toEqual([aceptado]);
      expect(await almacen.leer((tx) => tx.entrantes.obtener("ep99-no"))).toBeNull();
    });

    it("avisos, métricas y entrantes conviven y persisten tras reabrir", async () => {
      await sembrar();
      await almacen.transaccion(async (tx) => {
        await tx.avisos.marcar(["a", "b"], AHORA.toISOString());
        await tx.avisos.olvidar(["b"]);
        await tx.metricas.guardarEstado({
          episodioId: EPISODIO.id,
          red: "youtube",
          estado: "pendiente",
          mensaje: null,
          intentadoEn: AHORA.toISOString(),
        });
        await tx.comentarios.guardarEstado({
          red: "instagram",
          estado: "ok",
          mensaje: null,
          intentadoEn: AHORA.toISOString(),
        });
        await tx.entrantes.guardar(crearEntrante({ numero: 9 }));
      });
      almacen = await banco.reabrir();
      await almacen.leer(async (tx) => {
        expect([...(await tx.avisos.enviados())]).toEqual(["a"]);
        expect(await tx.metricas.estados()).toHaveLength(1);
        expect(await tx.comentarios.estados()).toHaveLength(1);
        expect(await tx.entrantes.listar()).toHaveLength(1);
        expect(await tx.comentarios.contarNoLeidos()).toBe(0);
      });
    });

    it("elimina un episodio con todo lo suyo y conserva la bitácora", async () => {
      const otro = crearEpisodio({ numero: 2 });
      const comentario = (episodioId: string, id: string) => ({
        id,
        episodioId,
        red: "youtube" as const,
        postRemoto: "post",
        autor: "Ana",
        texto: "Hola",
        publicadoEn: AHORA.toISOString(),
        vistoEn: AHORA.toISOString(),
        leido: false,
        respondidoEn: null,
        respuesta: null,
      });
      await sembrar();
      await escribir(async (tx) => {
        await tx.episodios.insertar(otro);
        for (const [n, { id }] of [EPISODIO, otro].entries()) {
          await tx.trabajos.crear(
            crearTrabajo({
              id: `t${n}`,
              peticionId: `p${n}`,
              episodioId: id,
              idempotencyKey: `k${n}`,
              estado: "exito",
              terminadoEn: AHORA.toISOString(),
            }),
          );
          await tx.metricas.guardar({
            episodioId: id,
            red: "youtube",
            leidoEn: AHORA.toISOString(),
            metricas: {
              vistas: 1,
              alcance: null,
              impresiones: null,
              meGusta: null,
              comentarios: null,
              compartidos: null,
              guardados: null,
            },
          });
          await tx.metricas.guardarEstado({
            episodioId: id,
            red: "youtube",
            estado: "pendiente",
            mensaje: null,
            intentadoEn: AHORA.toISOString(),
          });
          await tx.comentarios.guardarNuevos([comentario(id, `c${n}`)]);
          await tx.bitacora.agregar({
            ts: AHORA.toISOString(),
            evento: "creacion",
            origen: "v2",
            episodioId: id,
            datos: {},
          });
        }
      });

      await escribir((tx) => tx.episodios.eliminar(EPISODIO.id));

      expect(await listar()).toEqual([otro]);
      await almacen.leer(async (tx) => {
        expect((await tx.trabajos.listar()).map((t) => t.episodioId)).toEqual([otro.id]);
        expect((await tx.metricas.historial()).map((m) => m.episodioId)).toEqual([otro.id]);
        expect((await tx.metricas.estados()).map((m) => m.episodioId)).toEqual([otro.id]);
        expect((await tx.comentarios.listar()).map((c) => c.episodioId)).toEqual([otro.id]);
        expect((await tx.bitacora.listar({ episodioId: EPISODIO.id })).eventos).toHaveLength(1);
      });
      // El mismo episodio se puede volver a insertar: no quedaron publicaciones huérfanas.
      await sembrar();
      expect(await listar()).toEqual([EPISODIO, otro]);
    });

    it("persiste tras reabrir", async () => {
      await sembrar();
      almacen = await banco.reabrir();
      expect(await listar()).toEqual([EPISODIO]);
    });

    it("aborta ante una versión de esquema futura", async () => {
      await banco.marcarVersionFutura();
      await expect(banco.reabrir()).rejects.toThrow(/versión \d+/);
    });
  });
}
