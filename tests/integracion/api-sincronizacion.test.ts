import { appendFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import type { Resumen } from "../../src/server/dominio/resumen.ts";
import { codigoDe, crearAppPrueba } from "../apoyo/app.ts";
import { fechaRelativa } from "../apoyo/fabricas.ts";
import type { ItemV1 } from "../apoyo/raiz.ts";

interface Plan {
  digest: string;
  nuevos: string[];
  actualizados: unknown[];
  conflictos: unknown[];
  aplicado?: boolean;
}

describe("importación por HTTP", () => {
  it("muestra el plan sin escribir y lo aplica", async () => {
    const { pedir, almacen, raiz } = await crearAppPrueba({ importar: false, episodios: 3 });
    const arbol = await raiz.huellaArbol();

    const previo = await pedir("GET", "/api/importacion");
    const plan = previo.json<Plan>();
    expect(plan.nuevos).toHaveLength(3);
    expect(previo.body).not.toContain("escrituras");
    expect(await almacen.leer((tx) => tx.episodios.listar())).toEqual([]);

    const respuesta = await pedir("POST", "/api/importacion", { cuerpo: { digest: plan.digest } });
    expect(respuesta.json<Plan>()).toMatchObject({ aplicado: true });
    expect(await almacen.leer((tx) => tx.episodios.listar())).toHaveLength(3);
    expect(await raiz.huellaArbol()).toBe(arbol);
  });

  it("vuelve a leer cola.json: si cambió desde la vista previa, 409 y no escribe", async () => {
    const { pedir, almacen, raiz } = await crearAppPrueba({ importar: false, episodios: 3 });
    const { digest } = (await pedir("GET", "/api/importacion")).json<Plan>();
    (raiz.cola.items[2] as ItemV1).redes.tiktok.texto = "Cambiado en v1.";
    await raiz.guardarCola();

    const respuesta = await pedir("POST", "/api/importacion", { cuerpo: { digest } });

    expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([409, "plan_obsoleto"]);
    expect(await almacen.leer((tx) => tx.episodios.listar())).toEqual([]);
  });

  it("los errores de lectura no filtran rutas", async () => {
    const { pedir, raiz } = await crearAppPrueba({ importar: false, episodios: 1 });
    const { rm } = await import("node:fs/promises");
    await rm(raiz.rutaCola);

    const respuesta = await pedir("GET", "/api/importacion");

    expect(respuesta.statusCode).toBe(404);
    expect(respuesta.body).toContain("[ruta]");
    expect(respuesta.body).not.toContain(path.basename(raiz.base));
  });
});

describe("descubrimiento", () => {
  it("separa videos nuevos y versiones nuevas", async () => {
    const { pedir, raiz, idDe } = await crearAppPrueba({ episodios: 2 });
    const video = (carpeta: string, version: number) => `out/${carpeta}/${carpeta}-v${version}.mp4`;
    await raiz.escribir(video("003-loro", 1), "uno");
    await pedir("POST", "/api/episodios", {
      cuerpo: { video: video("003-loro", 1), portada: null, fechaHora: fechaRelativa(30) },
    });
    await raiz.escribir(video("003-loro", 3), "tres");
    await raiz.escribir(video("012-mar", 2), "a");
    await raiz.escribir(video("012-mar", 10), "b");
    await raiz.escribir("out/012-mar/portada-012-mar-1080x1920.png", "p");
    // Como video nuevo no se ofrece `projects/` ni un número ya usado.
    await raiz.escribir("projects/nuevo/out/nuevo-v1.mp4", "c");
    await raiz.escribir("projects/animal-2/out/animal-2-v3.mp4", "d");
    await raiz.escribir(video("002-repetido", 1), "e");

    const respuesta = await pedir("GET", "/api/descubrimiento");

    expect(respuesta.json()).toMatchObject({
      videosNuevos: [{ ruta: video("012-mar", 10), slug: "012-mar", version: 10 }],
      versionesNuevas: [
        // Primero lo de `out/`.
        { episodioId: "ep03-loro", version: 3, versionActual: 1 },
        { episodioId: idDe(2), version: 3, versionActual: 1 },
      ],
    });
    expect(respuesta.json<{ videosNuevos: unknown[] }>().videosNuevos).toHaveLength(1);
    expect(respuesta.json<{ portadas: unknown[] }>().portadas).toEqual([
      { ruta: "out/012-mar/portada-012-mar-1080x1920.png" },
    ]);
  });
});

describe("versiones de episodios aún en projects/", () => {
  it("se avisan y se ofrecen, sin ofrecer videos nuevos de projects/", async () => {
    const { pedir, raiz, idDe } = await crearAppPrueba();
    await raiz.escribir("projects/animal-9/out/animal-9-v2.mp4", "v2");
    await raiz.escribir("projects/mar/out/mar-v1.mp4", "m");

    expect((await pedir("GET", "/api/descubrimiento")).json()).toMatchObject({
      videosNuevos: [],
      versionesNuevas: [{ episodioId: idDe(9), version: 2 }],
    });
    const { alertas } = (await pedir("GET", "/api/resumen")).json<Resumen>();
    expect(alertas.find((a) => a.codigo === "version_nueva_video")?.episodioId).toBe(idDe(9));
  });
});

describe("resumen y alertas", () => {
  type Respuesta = Resumen;

  it("entrega KPIs, huecos y alertas; descarta las no críticas", async () => {
    const { pedir, raiz } = await crearAppPrueba();
    const video = (version: number) => `out/011-loro/011-loro-v${version}.mp4`;
    await raiz.escribir(video(1), "v1");
    await pedir("POST", "/api/episodios", {
      cuerpo: { video: video(1), portada: null, fechaHora: fechaRelativa(30) },
    });
    await raiz.escribir(video(2), "v2");
    const resumen = async () => (await pedir("GET", "/api/resumen")).json<Respuesta>();

    const antes = await resumen();
    expect(antes.kpis.youtube).toMatchObject({ total: 11, publicados: 1 });
    expect(Array.isArray(antes.huecos)).toBe(true);
    const nueva = antes.alertas.find((a) => a.codigo === "version_nueva_video");
    expect(nueva).toMatchObject({ episodioId: "ep11-loro" });
    expect(nueva?.clave.endsWith(":v2")).toBe(true);

    const descarte = await pedir("POST", "/api/alertas/descartar", {
      cuerpo: { clave: nueva?.clave },
    });
    expect(descarte.statusCode).toBe(204);
    expect((await resumen()).alertas.some((a) => a.codigo === "version_nueva_video")).toBe(false);

    // Una versión posterior vuelve a avisar.
    await raiz.escribir(video(3), "v3");
    expect((await resumen()).alertas.some((a) => a.codigo === "version_nueva_video")).toBe(true);
  });

  it("las críticas no se descartan y los conflictos con v1 aparecen", async () => {
    const { pedir, raiz, guardado, idDe } = await crearAppPrueba();
    const { rm } = await import("node:fs/promises");
    await rm(path.join(raiz.raiz, (await guardado(10)).video));
    await pedir("PUT", `/api/episodios/${idDe(9)}`, {
      cuerpo: { version: 1, redes: { tiktok: { texto: "Cambio en v2." } } },
    });
    (raiz.cola.items[8] as ItemV1).redes.tiktok.texto = "Cambio en v1.";
    await raiz.guardarCola();

    const resumen = async () => (await pedir("GET", "/api/resumen")).json<Respuesta>();
    const falta = (await resumen()).alertas.find((a) => a.codigo === "medio_faltante");
    expect(falta).toMatchObject({ gravedad: "critica", episodioId: idDe(10) });
    expect((await resumen()).alertas.some((a) => a.codigo === "conflicto_v1")).toBe(true);

    await pedir("POST", "/api/alertas/descartar", { cuerpo: { clave: falta?.clave } });
    expect((await resumen()).alertas.some((a) => a.clave === falta?.clave)).toBe(true);
  });

  it("funciona sin cola.json", async () => {
    const { pedir, raiz } = await crearAppPrueba();
    await writeFile(raiz.rutaCola, "{ roto");
    expect((await pedir("GET", "/api/resumen")).statusCode).toBe(200);
  });
});

describe("bitácora y configuración", () => {
  it("pagina, filtra y oculta rutas de v1", async () => {
    const { pedir, raiz, almacen } = await crearAppPrueba({ importar: false, episodios: 2 });
    await appendFile(
      raiz.rutaBitacora,
      `${JSON.stringify({ ts: "2030-01-09T11:00:00-06:00", evento: "subida", archivo: "C:\\Users\\alguien\\v.mp4" })}\n`,
    );
    const { digest } = (await pedir("GET", "/api/importacion")).json<Plan>();
    await pedir("POST", "/api/importacion", { cuerpo: { digest } });
    const total = (await almacen.leer((tx) => tx.bitacora.listar({ limite: 100 }))).eventos.length;
    expect(total).toBe(3);

    interface Pagina {
      eventos: { id: number; evento: string }[];
      siguiente: number | null;
    }
    const primera = (await pedir("GET", "/api/bitacora?limite=2")).json<Pagina>();
    expect(primera.eventos).toHaveLength(2);
    const segunda = await pedir("GET", `/api/bitacora?limite=2&cursor=${primera.siguiente}`);
    expect(segunda.json<Pagina>()).toMatchObject({ siguiente: null });
    expect(segunda.json<Pagina>().eventos).toHaveLength(1);

    const filtrada = await pedir("GET", "/api/bitacora?evento=subida");
    expect(filtrada.json<Pagina>().eventos).toHaveLength(1);
    expect(filtrada.body).toContain("[ruta]");
    expect(filtrada.body).not.toContain("alguien");

    for (const consulta of ["limite=0", "limite=999", "otro=1", "cursor=x"]) {
      expect((await pedir("GET", `/api/bitacora?${consulta}`)).statusCode).toBe(400);
    }
  });

  it("expone modo y zona, sin rutas", async () => {
    const { pedir } = await crearAppPrueba({ episodios: 1 });
    expect((await pedir("GET", "/api/config")).json()).toEqual({
      modoPublicacion: "desactivada",
      modo: "convivencia",
      zona: "America/Mexico_City",
    });
  });

  it("por defecto expone trabajos y conexiones, pero no deja publicar", async () => {
    const { pedir, idDe } = await crearAppPrueba({ episodios: 1 });
    expect((await pedir("GET", "/api/trabajos")).json()).toEqual({ trabajos: [] });
    expect((await pedir("GET", "/api/conexiones")).statusCode).toBe(200);
    const publicar = await pedir("POST", `/api/episodios/${idDe(1)}/publicar`, {
      cuerpo: { redes: ["youtube"], inmediato: false, huella: "a".repeat(64) },
      cabeceras: { "idempotency-key": "11111111-1111-4111-8111-111111111111" },
    });
    expect(publicar.statusCode).toBe(403);
  });
});
