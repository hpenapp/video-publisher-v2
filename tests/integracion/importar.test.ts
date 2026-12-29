import { appendFile, writeFile } from "node:fs/promises";
import { setTimeout as esperar } from "node:timers/promises";
import { afterEach, describe, expect, it } from "vitest";
import { REDES, type Red } from "../../src/compartido/redes.ts";
import type { Episodio } from "../../src/compartido/tipos.ts";
import { abrirAlmacenSqlite, EN_MEMORIA } from "../../src/server/almacen/sqlite.ts";
import { crearServicioHashes } from "../../src/server/casos/hashes.ts";
import { aplicar, hayEscrituras, leerOrigen, planear } from "../../src/server/casos/importar-v1.ts";
import { construirVista } from "../../src/server/dominio/vista.ts";
import { crearMediosDisco } from "../../src/server/medios/disco.ts";
import type { Almacen } from "../../src/server/puertos/almacen.ts";
import { AHORA } from "../apoyo/fabricas.ts";
import { crearRaiz, type ItemV1, type Raiz } from "../apoyo/raiz.ts";
import { crearTrabajo } from "./almacen.contrato.ts";

const RELOJ = { ahora: () => AHORA };
const abiertos: { raiz: Raiz; almacen: Almacen }[] = [];

afterEach(async () => {
  for (const { raiz, almacen } of abiertos.splice(0)) {
    await almacen.cerrar();
    await raiz.borrar();
  }
});

async function montar(episodios = 10) {
  const raiz = await crearRaiz({ episodios });
  const almacen = abrirAlmacenSqlite({ ruta: EN_MEMORIA, reloj: RELOJ });
  abiertos.push({ raiz, almacen });
  const plan = async () => {
    const origen = await leerOrigen(raiz.raiz);
    return almacen.leer((tx) => planear(origen, tx));
  };
  const importar = async () => aplicar(await plan(), almacen, RELOJ);
  const listar = () => almacen.leer((tx) => tx.episodios.listar());
  const episodio = async (n: number) => (await listar())[n - 1] as Episodio;
  const item = (n: number) => raiz.cola.items[n - 1] as ItemV1;
  const bitacora = async () =>
    (await almacen.leer((tx) => tx.bitacora.listar({ limite: 500 }))).eventos;
  /** Cambio hecho «en v2». */
  const editarV2 = async (n: number, cambiar: (e: Episodio) => void) => {
    const copia = structuredClone(await episodio(n));
    cambiar(copia);
    await almacen.transaccion((tx) => tx.episodios.actualizar(copia, copia.version));
  };
  return { raiz, almacen, plan, importar, listar, episodio, item, bitacora, editarV2 };
}

describe("importación inicial", () => {
  it.each([0, 3, 18, 25])("importa %i ítems y la segunda vez no cambia nada", async (n) => {
    const { raiz, almacen, plan, importar, listar, bitacora } = await montar(n);
    const arbol = await raiz.huellaArbol();

    const previo = await plan();
    expect(previo.nuevos).toHaveLength(n);
    expect(await listar()).toEqual([]);

    await importar();
    expect(await listar()).toHaveLength(n);

    const eventos = await bitacora();
    const estado = JSON.stringify([await listar(), eventos]);
    const segundo = await importar();
    expect(segundo).toMatchObject({
      nuevos: [],
      actualizados: [],
      conflictos: [],
      eventosNuevos: [],
    });
    expect(segundo.sinCambios).toHaveLength(n);
    expect(hayEscrituras(segundo)).toBe(false);
    expect(JSON.stringify([await listar(), await bitacora()])).toBe(estado);
    expect(await almacen.leer((tx) => tx.trabajos.listar())).toEqual([]);
    expect(await raiz.huellaArbol()).toBe(arbol);
  });

  it("conserva las combinaciones reales y la huella importada sigue vigente", async () => {
    const { raiz, almacen, importar, listar, item } = await montar(18);
    await importar();
    const episodios = await listar();

    for (const [indice, episodio] of episodios.entries()) {
      const original = item(indice + 1);
      for (const red of REDES) {
        const { estado, idRemoto, url, nota, idempotencyKey } = original.redes[red];
        expect(episodio.redes[red]).toMatchObject({
          estado,
          idRemoto,
          url,
          nota: nota ?? null,
          idempotencyKey,
          fechaHora: null,
          ciclo: 1,
        });
      }
    }
    expect(episodios[0]?.redes.instagram).toMatchObject({ estado: "programado", idRemoto: null });
    expect(episodios[1]?.redes.tiktok).toMatchObject({ estado: "programado", idRemoto: null });

    const hashes = crearServicioHashes(crearMediosDisco(raiz.raiz), almacen);
    const vistas = await Promise.all(
      episodios.map(async (episodio) =>
        construirVista(episodio, {
          hashVideo: await hashes.hashArchivo(episodio.video),
          hashPortada: await hashes.hashArchivo(episodio.portada as string),
          trabajos: [],
          ahora: AHORA,
        }),
      ),
    );
    expect(vistas.map((v) => v.aprobacionVigente)).toEqual(
      episodios.map((_e, indice) => indice < 8),
    );
    expect(vistas[0]).toMatchObject({
      estado: "programado",
      soloLectura: true,
      bloqueadoPor: [...REDES],
      siguientePaso: "ninguno",
      medios: { video: true, portada: true },
      problemas: [],
    });
    expect(vistas[1]).toMatchObject({ estado: "aprobado", siguientePaso: "manual" });
    expect(vistas[1]?.redes.instagram).toMatchObject({
      estadoVisible: "aprobado",
      fechaEfectiva: item(2).fechaHora,
      trabajo: null,
    });
    expect(vistas[1]?.redes.instagram.textoCompleto).toContain("#niños");
    expect(vistas[8]).toMatchObject({
      estado: "borrador",
      soloLectura: false,
      siguientePaso: "aprobar",
    });
    expect(JSON.stringify(vistas)).not.toContain(JSON.stringify(raiz.base).slice(1, -1));
  });

  it("deja un solo evento propio y los de v1 con su origen", async () => {
    const { importar, bitacora } = await montar(2);
    await importar();
    expect((await bitacora()).map((e) => [e.origen, e.evento])).toEqual([
      ["v2", "importacion"],
      ["v1", "creacion"],
    ]);
  });

  it("tolera campos extra y portada ausente", async () => {
    const { raiz, importar, episodio } = await montar(1);
    const item = raiz.cola.items[0] as ItemV1;
    Object.assign(raiz.cola, { extra: 1 });
    Object.assign(item, { otro: true, portada: null });
    Object.assign(item.redes.tiktok, { _vista: {} });
    await raiz.guardarCola();
    await importar();
    expect((await episodio(1)).portada).toBeNull();
  });

  it.each([
    ["javascript:alert(1)", null],
    ["data:text/html,x", null],
    ["//ejemplo.invalid/x", null],
    ["ftp://ejemplo.invalid/x", null],
    ["http://ejemplo.invalid/x", "http://ejemplo.invalid/x"],
    ["https://ejemplo.invalid/x", "https://ejemplo.invalid/x"],
  ])("solo conserva enlaces http(s): %s", async (url, esperado) => {
    const { raiz, importar, episodio } = await montar(1);
    (raiz.cola.items[0] as ItemV1).redes.youtube.url = url;
    await raiz.guardarCola();
    await importar();
    expect((await episodio(1)).redes.youtube.url).toBe(esperado);
  });

  it.each<[string, (raiz: Raiz) => void]>([
    ["versión 2", (raiz) => Object.assign(raiz.cola, { version: 2 })],
    ["id repetido", (raiz) => raiz.cola.items.push(structuredClone(raiz.cola.items[0] as ItemV1))],
    ["ruta absoluta", (raiz) => Object.assign(raiz.cola.items[0] as ItemV1, { video: "C:/x.mp4" })],
    ["fecha imposible", (raiz) => Object.assign(raiz.cola.items[0] as ItemV1, { fechaHora: "x" })],
    [
      "sin una red",
      (raiz) => Reflect.deleteProperty((raiz.cola.items[0] as ItemV1).redes, "tiktok"),
    ],
  ])("rechaza %s sin escribir", async (_nombre, estropear) => {
    const { raiz, importar, listar, bitacora } = await montar(2);
    estropear(raiz);
    await raiz.guardarCola();
    await expect(importar()).rejects.toMatchObject({ codigo: "datos_invalidos" });
    expect(await listar()).toEqual([]);
    expect(await bitacora()).toEqual([]);
  });

  it("un JSON roto no escribe nada", async () => {
    const { raiz, importar, listar, bitacora } = await montar(2);
    await writeFile(raiz.rutaCola, '{"version": 1, "items": [');
    const arbol = await raiz.huellaArbol();
    await expect(importar()).rejects.toThrow("no es JSON válido");
    expect(await listar()).toEqual([]);
    expect(await bitacora()).toEqual([]);
    expect(await raiz.huellaArbol()).toBe(arbol);
  });

  it("reintenta si cola.json está a medio escribir", async () => {
    const { raiz, importar, listar } = await montar(2);
    await writeFile(raiz.rutaCola, '{"version": 1, "it');
    const terminar = esperar(100).then(() => raiz.guardarCola());
    await importar();
    await terminar;
    expect(await listar()).toHaveLength(2);
  });

  it("distingue líneas idénticas de la bitácora y avisa de la última truncada", async () => {
    const { raiz, importar, bitacora } = await montar(1);
    const linea = JSON.stringify({
      ts: "2030-01-09T11:00:00-06:00",
      evento: "edicion",
      id: "ep01",
    });
    await writeFile(raiz.rutaBitacora, `${linea}\r\n${linea}\n{"ts": "2030-01-0`);
    const primero = await importar();
    expect(primero.eventosNuevos).toHaveLength(2);
    expect(primero.avisos).toEqual([expect.stringContaining("última línea")]);
    expect((await bitacora()).filter((e) => e.origen === "v1")).toHaveLength(2);

    // v1 termina la línea y repite una vez más la idéntica: solo entran las dos nuevas.
    await writeFile(raiz.rutaBitacora, `${linea}\n${linea}\n`);
    await appendFile(raiz.rutaBitacora, `${linea}\n{"ts":"t","evento":"aprobacion"}\n`);
    const segundo = await importar();
    expect(segundo.eventosNuevos).toHaveLength(2);
    expect(segundo.avisos).toEqual([]);
    expect((await bitacora()).filter((e) => e.origen === "v1")).toHaveLength(4);
  });
});

describe("comparación a tres bandas", () => {
  const borrador = 9;
  const unidad = (red?: Red) => ({ episodioId: "ep09-animal-9", ...(red ? { red } : {}) });

  async function importado() {
    const banco = await montar(10);
    await banco.importar();
    return banco;
  }

  it("v1 no cambió y v2 sí: nada", async () => {
    const { importar, editarV2, episodio } = await importado();
    await editarV2(borrador, (e) => {
      e.redes.tiktok.texto = "solo en v2";
      e.redes.youtube.estado = "programado";
    });
    const plan = await importar();
    expect(plan).toMatchObject({ actualizados: [], conflictos: [] });
    expect((await episodio(borrador)).redes.tiktok.texto).toBe("solo en v2");
  });

  it("v1 cambió y v2 no: se aplica v1", async () => {
    const { raiz, importar, episodio, item } = await importado();
    item(borrador).redes.tiktok.texto = "nuevo en v1";
    item(borrador).redes.youtube.nota = "nota nueva";
    await raiz.guardarCola();
    const plan = await importar();
    expect(plan.actualizados).toEqual([unidad(), unidad("youtube")]);
    expect(await episodio(borrador)).toMatchObject({
      version: 2,
      redes: { tiktok: { texto: "nuevo en v1" }, youtube: { nota: "nota nueva" } },
    });
    expect(hayEscrituras(await importar())).toBe(false);
  });

  it("los dos cambiaron igual: solo se actualiza la base", async () => {
    const { raiz, importar, editarV2, episodio, item } = await importado();
    item(borrador).redes.tiktok.texto = "igual";
    await raiz.guardarCola();
    await editarV2(borrador, (e) => {
      e.redes.tiktok.texto = "igual";
    });
    const plan = await importar();
    expect(plan).toMatchObject({ actualizados: [], conflictos: [] });
    expect(plan.escrituras.bases).toHaveLength(1);
    expect((await episodio(borrador)).version).toBe(2);
    expect(hayEscrituras(await importar())).toBe(false);
  });

  it("los dos cambiaron distinto: conflicto, se conserva v2 y se repite el aviso", async () => {
    const { raiz, importar, editarV2, episodio, item } = await importado();
    item(borrador).redes.tiktok.texto = "de v1";
    item(borrador).redes.facebook.nota = "de v1";
    await raiz.guardarCola();
    await editarV2(borrador, (e) => {
      e.redes.tiktok.texto = "de v2";
      e.redes.facebook.nota = "de v2";
    });
    for (let vez = 0; vez < 2; vez += 1) {
      const plan = await importar();
      expect(plan.conflictos).toMatchObject([unidad(), unidad("facebook")]);
      expect(plan.actualizados).toEqual([]);
      expect(plan.sinCambios).not.toContain("ep09-animal-9");
    }
    expect((await episodio(borrador)).redes).toMatchObject({
      tiktok: { texto: "de v2" },
      facebook: { nota: "de v2" },
    });
  });

  it("una fecha propia por red cuenta como cambio de v2", async () => {
    const { raiz, importar, editarV2, episodio, item } = await importado();
    item(borrador).fechaHora = "2030-03-01T15:00:00-06:00";
    await raiz.guardarCola();
    await editarV2(borrador, (e) => {
      e.redes.tiktok.fechaHora = "2030-02-01T15:00:00-06:00";
    });
    expect((await importar()).conflictos).toMatchObject([unidad()]);
    expect((await episodio(borrador)).redes.tiktok.fechaHora).toBe("2030-02-01T15:00:00-06:00");
  });

  it("v1 la tiene en la plataforma y v2 no: gana v1 aunque v2 haya cambiado", async () => {
    const { raiz, importar, editarV2, episodio, item } = await importado();
    Object.assign(item(borrador).redes.youtube, { estado: "programado", idRemoto: "yt-9" });
    await raiz.guardarCola();
    await editarV2(borrador, (e) => {
      e.redes.youtube.ultimoError = "falló en v2";
    });
    const plan = await importar();
    expect(plan.conflictos).toEqual([]);
    expect(plan.actualizados).toEqual([unidad("youtube")]);
    expect((await episodio(borrador)).redes.youtube).toMatchObject({
      estado: "programado",
      idRemoto: "yt-9",
      ultimoError: null,
    });
  });

  it.each(["pendiente", "en_curso", "incierto"] as const)(
    "en la plataforma en v1 pero con trabajo %s en v2: conflicto",
    async (estado) => {
      const { raiz, almacen, importar, episodio, item } = await importado();
      Object.assign(item(borrador).redes.youtube, { estado: "programado", idRemoto: "yt-9" });
      await raiz.guardarCola();
      await almacen.transaccion((tx) =>
        tx.trabajos.crear(crearTrabajo({ episodioId: "ep09-animal-9", estado })),
      );
      const plan = await importar();
      expect(plan.conflictos).toMatchObject([unidad("youtube")]);
      expect((await episodio(borrador)).redes.youtube.estado).toBe("borrador");
    },
  );

  it("no marca «aprobado» si la aprobación de v1 quedó en conflicto", async () => {
    const { raiz, importar, editarV2, episodio, item } = await importado();
    item(borrador).aprobacion = { por: "a", fecha: "f", huella: "h", textoDelSi: "sí" };
    for (const red of REDES) item(borrador).redes[red].estado = "aprobado";
    await raiz.guardarCola();
    await editarV2(borrador, (e) => {
      e.redes.tiktok.texto = "editado en v2";
    });
    const plan = await importar();
    expect(plan.conflictos).toHaveLength(5);
    expect(await episodio(borrador)).toMatchObject({
      aprobacion: null,
      redes: { youtube: { estado: "borrador" } },
    });
  });

  it("no borra lo que desaparece de v1", async () => {
    const { raiz, importar, listar } = await importado();
    raiz.cola.items.pop();
    await raiz.guardarCola();
    const plan = await importar();
    expect(plan.avisos).toEqual([expect.stringContaining("ep10-animal-10 ya no está en v1")]);
    expect(await listar()).toHaveLength(10);
  });

  it("un número ya usado en v2 es conflicto y no rompe la importación", async () => {
    const { raiz, importar, listar, item } = await importado();
    const intruso = structuredClone(item(borrador));
    intruso.id = "ep09-intruso";
    raiz.cola.items.splice(borrador - 1, 1, intruso);
    await raiz.guardarCola();
    const plan = await importar();
    expect(plan.conflictos).toMatchObject([{ episodioId: "ep09-intruso" }]);
    expect(await listar()).toHaveLength(10);
  });

  it.each(["al final", "antes"])(
    "renumerar libera el número para un episodio nuevo (%s en la cola)",
    async (posicion) => {
      const { raiz, importar, listar, item } = await importado();
      const nuevo = structuredClone(item(10));
      nuevo.id = "ep10-relevo";
      item(10).episodio = 99;
      raiz.cola.items.splice(posicion === "antes" ? 9 : 10, 0, nuevo);
      await raiz.guardarCola();

      const plan = await importar();
      expect(plan.conflictos).toEqual([]);
      expect(plan.nuevos).toEqual(["ep10-relevo"]);
      expect((await listar()).slice(-2).map((e) => [e.id, e.numero])).toEqual([
        ["ep10-relevo", 10],
        ["ep10-animal-10", 99],
      ]);
      expect(hayEscrituras(await importar())).toBe(false);
    },
  );

  it("rechaza un plan que quedó viejo", async () => {
    const { raiz, almacen, plan, editarV2, episodio, item } = await importado();
    item(borrador).redes.tiktok.texto = "nuevo en v1";
    await raiz.guardarCola();
    const viejo = await plan();
    await editarV2(borrador, (e) => {
      e.redes.tiktok.texto = "cambio mientras tanto";
    });
    await expect(aplicar(viejo, almacen, RELOJ)).rejects.toMatchObject({
      codigo: "plan_obsoleto",
    });
    expect((await episodio(borrador)).redes.tiktok.texto).toBe("cambio mientras tanto");
  });
});
