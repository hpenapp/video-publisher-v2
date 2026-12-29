/** API de Analytics: panel por rango, mejores horas y datos sintéticos del simulador. */
import { describe, expect, it } from "vitest";
import {
  type MejoresHorasRed,
  metricasVacias,
  type PanelMetricas,
  type ResultadoActualizarMetricas,
} from "../../src/compartido/metricas.ts";
import type { Red } from "../../src/compartido/redes.ts";
import { crearRecolectorMetricas } from "../../src/server/casos/metricas.ts";
import { crearPublicadores } from "../../src/server/publicadores/indice.ts";
import { crearLectorEntorno } from "../../src/server/puertos/entorno.ts";
import type { Publicadores } from "../../src/server/puertos/publicador.ts";
import { codigoDe, crearAppPrueba } from "../apoyo/app.ts";
import { AHORA } from "../apoyo/fabricas.ts";

const HORA = 3_600_000;

async function montar() {
  const reloj = { ahora: () => new Date(AHORA.getTime() + desplazamiento) };
  let desplazamiento = 0;
  const publicadores = crearPublicadores({
    modo: "simulador",
    lector: crearLectorEntorno({}),
    reloj,
    pausaSimuladorMs: 1,
  });
  const app = await crearAppPrueba({ publicadores });
  // Instagram del episodio 9 «ya publicado», como si el simulador lo hubiera subido.
  await app.almacen.transaccion(async (tx) => {
    const episodio = await tx.episodios.obtener(app.idDe(9));
    if (!episodio) throw new Error("falta el episodio");
    const redes = {
      ...episodio.redes,
      instagram: {
        ...episodio.redes.instagram,
        estado: "publicado" as const,
        idRemoto: "sim-ig-1",
      },
    };
    await tx.episodios.actualizar({ ...episodio, redes }, episodio.version);
  });
  const recolector = crearRecolectorMetricas({
    modo: "simulador",
    almacen: app.almacen,
    publicadores,
    reloj,
    entorno: {},
  });
  return {
    ...app,
    recolector,
    avanzar: (ms: number) => {
      desplazamiento += ms;
    },
  };
}

describe("GET /api/metricas", () => {
  it("devuelve el panel con datos sintéticos del simulador y la tendencia crece", async () => {
    const app = await montar();
    // Las fixtures traen además YouTube publicado en v1: también se lee.
    expect(await app.recolector.recolectar()).toBeGreaterThanOrEqual(1);
    // Se lee más de una vez; el simulador devuelve cifras mayores cada vez.
    app.avanzar(2 * HORA);
    await app.recolector.recolectar();

    const respuesta = await app.pedir("GET", "/api/metricas?dias=7");
    expect(respuesta.statusCode).toBe(200);
    const panel = respuesta.json<PanelMetricas>();
    expect(panel.dias).toBe(7);
    const ig = panel.redes.find((r) => r.red === "instagram");
    expect(ig).toMatchObject({ estado: "ok", publicadas: 1, medidas: 1 });
    expect(ig?.total.vistas).toBeGreaterThan(0);
    expect(ig?.serie).toHaveLength(7);
    expect(panel.redes.find((r) => r.red === "facebook")?.estado).toBe("sin_datos");
    const fila = panel.episodios.find((e) => e.episodioId === app.idDe(9));
    expect(fila?.redes.find((r) => r.red === "instagram")).toMatchObject({ estado: "ok" });
  });

  it("por defecto 30 días; solo acepta 7, 30 o 90", async () => {
    const app = await montar();
    expect((await app.pedir("GET", "/api/metricas")).json<PanelMetricas>().dias).toBe(30);
    expect((await app.pedir("GET", "/api/metricas?dias=90")).json<PanelMetricas>().dias).toBe(90);
    for (const malo of ["5", "abc", "7&x=1"]) {
      const r = await app.pedir("GET", `/api/metricas?dias=${malo}`);
      expect(r.statusCode).toBe(400);
      expect(codigoDe(r)).toBe("datos_invalidos");
    }
  });

  it("exige sesión como el resto de /api", async () => {
    const app = await crearAppPrueba({ env: { VP_ACCESO_CLAVE: "clave-de-prueba-larga-1234" } });
    expect((await app.pedir("GET", "/api/metricas")).statusCode).toBe(401);
    expect((await app.pedir("GET", "/api/metricas/mejores-horas")).statusCode).toBe(401);
  });
});

describe("GET /api/metricas/mejores-horas", () => {
  it("con pocos datos dice «insuficiente» en cada red y no recomienda nada", async () => {
    const app = await montar();
    await app.recolector.recolectar();
    const { redes } = (await app.pedir("GET", "/api/metricas/mejores-horas")).json<{
      redes: MejoresHorasRed[];
    }>();
    expect(redes.map((r) => r.red)).toEqual(["youtube", "tiktok", "instagram", "facebook"]);
    for (const red of redes) {
      expect(red).toMatchObject({ estado: "insuficiente", propias: [], zernio: null, minimo: 10 });
    }
    expect(redes.find((r) => r.red === "instagram")?.medidas).toBe(1);
  });
});

describe("POST /api/metricas/actualizar", () => {
  /** Publicadores simulados cuyas métricas se pueden bloquear y que cuentan las lecturas. */
  async function montarControlado(modo: "simulador" | "desactivada" = "simulador") {
    const reloj = { ahora: () => new Date(AHORA.getTime() + desplazamiento) };
    let desplazamiento = 0;
    const base = crearPublicadores({
      modo: "simulador",
      lector: crearLectorEntorno({}),
      reloj,
      pausaSimuladorMs: 1,
    });
    const lecturas: Red[] = [];
    const control = { permiso: false };
    const publicadores = Object.fromEntries(
      (Object.keys(base) as Red[]).map((red) => [
        red,
        {
          ...base[red],
          metricas: async () => {
            lecturas.push(red);
            return control.permiso
              ? { estado: "ok" as const, metricas: { ...metricasVacias(), vistas: 77 } }
              : { estado: "sin_permiso" as const, mensaje: "Falta permiso de lectura." };
          },
        },
      ]),
    ) as unknown as Publicadores;
    const app = await crearAppPrueba({ publicadores, env: { VP_PUBLICACION: modo } });
    await app.almacen.transaccion(async (tx) => {
      const episodio = await tx.episodios.obtener(app.idDe(9));
      if (!episodio) throw new Error("falta el episodio");
      const redes = {
        ...episodio.redes,
        instagram: { ...episodio.redes.instagram, estado: "publicado" as const, idRemoto: "ig-1" },
      };
      await tx.episodios.actualizar({ ...episodio, redes }, episodio.version);
    });
    const recolector = crearRecolectorMetricas({
      modo: "simulador",
      almacen: app.almacen,
      publicadores,
      reloj,
      entorno: {},
    });
    return {
      ...app,
      recolector,
      control,
      lecturas,
      avanzar: (ms: number) => {
        desplazamiento += ms;
      },
    };
  }

  it("tras «sin_permiso» el barrido normal espera 24 h; actualizar reintenta al instante", async () => {
    const app = await montarControlado();
    expect(await app.recolector.recolectar()).toBeGreaterThanOrEqual(1);
    const primeras = app.lecturas.length;
    const bloqueado = (await app.pedir("GET", "/api/metricas")).json<PanelMetricas>();
    expect(bloqueado.redes.find((r) => r.red === "instagram")?.estado).toBe("sin_permiso");

    app.avanzar(HORA);
    expect(await app.recolector.recolectar()).toBe(0);
    expect(app.lecturas).toHaveLength(primeras);

    app.control.permiso = true;
    const r = await app.pedir("POST", "/api/metricas/actualizar", { cuerpo: {} });
    expect(r.statusCode).toBe(200);
    const resultado = r.json<ResultadoActualizarMetricas>();
    expect(resultado.modo).toBe("simulador");
    expect(resultado.lecturas).toBeGreaterThanOrEqual(1);
    const panel = (await app.pedir("GET", "/api/metricas")).json<PanelMetricas>();
    const ig = panel.redes.find((x) => x.red === "instagram");
    expect(ig).toMatchObject({ estado: "ok", medidas: 1 });
    expect(ig?.total.vistas).toBe(77);
  });

  it("con { red } consulta solo esa red", async () => {
    const app = await montarControlado();
    app.control.permiso = true;
    const r = await app.pedir("POST", "/api/metricas/actualizar", { cuerpo: { red: "instagram" } });
    expect(r.statusCode).toBe(200);
    expect(r.json<ResultadoActualizarMetricas>()).toEqual({ lecturas: 1, modo: "simulador" });
    expect(app.lecturas).toEqual(["instagram"]);
  });

  it("en modo desactivada no consulta nada", async () => {
    const app = await montarControlado("desactivada");
    const r = await app.pedir("POST", "/api/metricas/actualizar", { cuerpo: {} });
    expect(r.statusCode).toBe(200);
    expect(r.json<ResultadoActualizarMetricas>()).toEqual({ lecturas: 0, modo: "desactivada" });
    expect(app.lecturas).toHaveLength(0);
  });

  it("rechaza una red inválida o claves desconocidas", async () => {
    const app = await montarControlado();
    for (const cuerpo of [{ red: "myspace" }, { otra: 1 }, { red: "youtube", extra: true }]) {
      const r = await app.pedir("POST", "/api/metricas/actualizar", { cuerpo });
      expect(r.statusCode).toBe(400);
      expect(codigoDe(r)).toBe("datos_invalidos");
    }
    expect(app.lecturas).toHaveLength(0);
  });

  it("exige sesión", async () => {
    const app = await crearAppPrueba({ env: { VP_ACCESO_CLAVE: "clave-de-prueba-larga-1234" } });
    const r = await app.pedir("POST", "/api/metricas/actualizar", { cuerpo: {} });
    expect(r.statusCode).toBe(401);
  });

  it("el barrido automático no se solapa con una actualización en curso", async () => {
    const reloj = { ahora: () => AHORA };
    const base = crearPublicadores({
      modo: "simulador",
      lector: crearLectorEntorno({}),
      reloj,
      pausaSimuladorMs: 1,
    });
    let abrir: () => void = () => {};
    const puerta = new Promise<void>((res) => {
      abrir = res;
    });
    let concurrentes = 0;
    let maximo = 0;
    const publicadores = Object.fromEntries(
      (Object.keys(base) as Red[]).map((red) => [
        red,
        {
          ...base[red],
          metricas: async () => {
            concurrentes += 1;
            maximo = Math.max(maximo, concurrentes);
            await puerta;
            concurrentes -= 1;
            return { estado: "ok" as const, metricas: metricasVacias() };
          },
        },
      ]),
    ) as unknown as Publicadores;
    const app = await crearAppPrueba({ publicadores, env: { VP_PUBLICACION: "simulador" } });
    const recolector = crearRecolectorMetricas({
      modo: "simulador",
      almacen: app.almacen,
      publicadores,
      reloj,
      entorno: {},
    });
    const manual = recolector.actualizar();
    await new Promise((res) => setTimeout(res, 20));
    expect(await recolector.recolectar()).toBe(0);
    abrir();
    expect((await manual).lecturas).toBeGreaterThanOrEqual(1);
    expect(maximo).toBe(1);
  });
});
