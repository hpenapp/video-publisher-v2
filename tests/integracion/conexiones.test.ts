/** Diagnóstico de conexiones y relectura del registro con un ejecutor falso (plan §6 y §7.2). */
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Conexion, ConexionZernio } from "../../src/server/casos/conexiones.ts";
import { VARIABLES_PLATAFORMAS } from "../../src/server/puertos/entorno.ts";
import { crearLectorWindows } from "../../src/server/seguridad/entorno-windows.ts";
import { crearAppPrueba, type OpcionesApp } from "../apoyo/app.ts";
import { CLAVE_ZERNIO, crearPlataforma, type Plataforma, SECRETOS } from "../apoyo/plataformas.ts";

const plataformas: Plataforma[] = [];
afterEach(async () => {
  for (const plataforma of plataformas.splice(0)) await plataforma.cerrar();
});

/** Imita `reg query HKCU\Environment /v NOMBRE`. */
function registroFalso(valores: Record<string, string>, tipo = "REG_SZ") {
  const llamadas: [string, string[]][] = [];
  const ejecutar = async (comando: string, argumentos: string[]) => {
    llamadas.push([comando, argumentos]);
    const nombre = argumentos.at(-1) ?? "";
    const valor = valores[nombre];
    if (valor === undefined) throw new Error("ERROR: no se encuentra la clave.");
    return `\r\nHKEY_CURRENT_USER\\Environment\r\n    ${nombre}    ${tipo}    ${valor}\r\n\r\n`;
  };
  return { llamadas, ejecutar };
}

async function conexiones(opciones: OpcionesApp = {}) {
  const app = await crearAppPrueba({ episodios: 1, ...opciones });
  const respuesta = await app.pedir("GET", "/api/conexiones");
  const redes = respuesta.json<{ redes: Conexion[] }>().redes;
  const de = (red: string) => redes.find((c) => c.red === red) as Conexion;
  return { ...app, respuesta, redes, de };
}

describe("estado por red", () => {
  it("sin variables, todo falta", async () => {
    const { redes } = await conexiones();
    expect(redes.map((c) => [c.red, c.estado])).toEqual([
      ["youtube", "falta"],
      ["tiktok", "falta"],
      ["instagram", "falta"],
      ["facebook", "falta"],
    ]);
    for (const conexion of redes) {
      expect(conexion.comprobacion).toBeNull();
      expect(conexion.notas.length).toBeGreaterThan(0);
      expect(conexion.instrucciones.length).toBeGreaterThan(0);
    }
  });

  it("con todo, listo; y jamás aparece un valor", async () => {
    const { redes, respuesta, log } = await conexiones({ env: SECRETOS });
    expect(redes.map((c) => c.estado)).toEqual(["listo", "listo", "listo", "listo"]);
    for (const valor of Object.values(SECRETOS)) {
      expect(respuesta.body).not.toContain(valor);
      expect(log.join("")).not.toContain(valor);
    }
  });

  it.each([
    ["youtube", { YOUTUBE_CLIENT_ID: "abc-123456" }],
    ["facebook", { META_PAGE_ID: "abc-123456" }],
    ["instagram", { META_IG_USER_ID: "abc-123456" }],
    ["tiktok", { TIKTOK_CLIENT_KEY: "abc-123456" }],
  ] as [string, Record<string, string>][])("%s a medias es parcial", async (red, env) => {
    const { de } = await conexiones({ env });
    expect(de(red).estado).toBe("parcial");
  });

  it("cada red de Meta se evalúa por separado", async () => {
    const { de } = await conexiones({
      env: { META_PAGE_ACCESS_TOKEN: "token-123456", META_PAGE_ID: "1" },
    });
    expect(de("facebook").estado).toBe("listo");
    expect(de("instagram").estado).toBe("parcial");
    expect(de("instagram").variables).toEqual([
      { nombre: "META_IG_USER_ID", presente: false, obligatoria: true },
      { nombre: "META_PAGE_ACCESS_TOKEN", presente: true, obligatoria: true },
      { nombre: "META_GRAPH_VERSION", presente: false, obligatoria: false },
    ]);
  });

  it("TikTok: vale solo el access token", async () => {
    const { de } = await conexiones({ env: { TIKTOK_ACCESS_TOKEN: "token-123456" } });
    expect(de("tiktok").estado).toBe("listo");
    expect(de("tiktok").variables.filter((v) => v.obligatoria)).toEqual([
      { nombre: "TIKTOK_ACCESS_TOKEN", presente: true, obligatoria: true },
    ]);
  });

  it("TikTok: valen las tres de renovación", async () => {
    const { de } = await conexiones({
      env: {
        TIKTOK_CLIENT_KEY: "k-123456",
        TIKTOK_CLIENT_SECRET: "s-123456",
        TIKTOK_REFRESH_TOKEN: "r-123456",
      },
    });
    expect(de("tiktok").estado).toBe("listo");
    expect(
      de("tiktok")
        .variables.filter((v) => v.obligatoria)
        .map((v) => v.nombre),
    ).toEqual(["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET", "TIKTOK_REFRESH_TOKEN"]);
  });
});

describe("registro de Windows", () => {
  it("consulta solo la lista cerrada, con prioridad al registro y sin escribirlo", async () => {
    const env: Record<string, string> = {
      YOUTUBE_CLIENT_ID: "del-proceso",
      META_PAGE_ID: "solo-en-el-proceso",
    };
    const registro = registroFalso({ YOUTUBE_CLIENT_ID: "del registro", OTRA_COSA: "no" });
    const lector = crearLectorWindows(env, registro.ejecutar);
    expect(registro.llamadas).toEqual([]);
    expect(lector.leer("YOUTUBE_CLIENT_ID")).toBe("del-proceso");

    const salidas = [vi.spyOn(process.stdout, "write"), vi.spyOn(process.stderr, "write")];
    await lector.refrescar();
    for (const salida of salidas) {
      expect(JSON.stringify(salida.mock.calls)).not.toContain("del registro");
      salida.mockRestore();
    }

    expect(registro.llamadas).toEqual(
      VARIABLES_PLATAFORMAS.map((nombre) => ["reg", ["query", "HKCU\\Environment", "/v", nombre]]),
    );
    expect(lector.leer("YOUTUBE_CLIENT_ID")).toBe("del registro");
    expect(lector.leer("META_PAGE_ID")).toBe("solo-en-el-proceso");
    expect(env.OTRA_COSA).toBeUndefined();
  });

  it("entiende REG_EXPAND_SZ", async () => {
    const registro = registroFalso({ TIKTOK_ACCESS_TOKEN: "valor-1" }, "REG_EXPAND_SZ");
    const lector = crearLectorWindows({}, registro.ejecutar);
    await lector.refrescar();
    expect(lector.leer("TIKTOK_ACCESS_TOKEN")).toBe("valor-1");
  });

  it.each(["desactivada", "simulador"])("en modo %s nunca se invoca", async (modo) => {
    const registro = registroFalso(SECRETOS);
    const plataforma = await crearPlataforma();
    plataformas.push(plataforma);
    const app = await crearAppPrueba({
      episodios: 1,
      env: { VP_PUBLICACION: modo },
      lector: (env) => crearLectorWindows(env, registro.ejecutar),
      publicadores: { destinos: plataforma.destinos },
    });
    await app.pedir("GET", "/api/conexiones");
    const respuesta = await app.pedir("POST", "/api/conexiones/comprobar", { cuerpo: {} });
    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.json().redes.map((c: Conexion) => c.comprobacion)).toEqual(
      Array(4).fill(null),
    );
    expect(registro.llamadas).toEqual([]);
    expect(plataforma.peticiones).toEqual([]);
  });

  it("en `real` contra la plataforma falsa: solo al comprobar y sin filtrar valores", async () => {
    const registro = registroFalso(SECRETOS);
    const plataforma = await crearPlataforma();
    plataformas.push(plataforma);
    plataforma.cuando("youtube:token", "401");
    const app = await crearAppPrueba({
      episodios: 1,
      env: { VP_PUBLICACION: "real" },
      lector: (env) => crearLectorWindows(env, registro.ejecutar),
      publicadores: { destinos: plataforma.destinos },
    });

    const antes = await app.pedir("GET", "/api/conexiones");
    expect(antes.json().redes.every((c: Conexion) => c.estado === "falta")).toBe(true);
    expect(registro.llamadas).toEqual([]);
    expect(plataforma.peticiones).toEqual([]);

    const respuesta = await app.pedir("POST", "/api/conexiones/comprobar", { cuerpo: {} });
    expect(registro.llamadas).toHaveLength(VARIABLES_PLATAFORMAS.length);
    const redes = respuesta.json<{ redes: Conexion[] }>().redes;
    expect(redes.map((c) => [c.estado, c.comprobacion?.ok ?? null])).toEqual([
      ["listo", false],
      ["listo", null],
      ["listo", true],
      ["listo", true],
    ]);
    for (const [nombre, valor] of Object.entries(SECRETOS)) {
      if (/TOKEN|SECRET/.test(nombre)) expect(respuesta.body).not.toContain(valor);
    }
    expect(plataforma.pasos().toSorted()).toEqual([
      "meta:comprobar",
      "meta:comprobar",
      "youtube:token",
    ]);
  });

  it("comprobar exige un cuerpo vacío y el origen propio", async () => {
    const app = await crearAppPrueba({ episodios: 1 });
    const extra = await app.pedir("POST", "/api/conexiones/comprobar", { cuerpo: { x: 1 } });
    expect(extra.statusCode).toBe(400);
    const ajeno = await app.pedir("POST", "/api/conexiones/comprobar", {
      cuerpo: {},
      cabeceras: { origin: "http://ajeno.example" },
    });
    expect(ajeno.statusCode).toBe(403);
  });
});

describe("Zernio", () => {
  const vista = (cuerpo: string) =>
    JSON.parse(cuerpo) as { redes: Conexion[]; zernio: ConexionZernio };

  it("sin clave: Zernio «falta» y Instagram y TikTok usan sus variables directas", async () => {
    const app = await crearAppPrueba({ episodios: 1 });
    const { redes, zernio } = vista((await app.pedir("GET", "/api/conexiones")).body);
    expect(zernio.estado).toBe("falta");
    expect(zernio.variable).toEqual({ nombre: "ZERNIO_API_KEY", presente: false });
    expect(zernio.cuentas).toEqual([]);
    const instagram = redes.find((c) => c.red === "instagram") as Conexion;
    expect(instagram.variables.map((v) => v.nombre)).toContain("META_IG_USER_ID");
    expect(instagram.notas.join(" ")).toMatch(/La API no programa/);
  });

  it("con clave: Instagram y TikTok piden solo ZERNIO_API_KEY y ya no dicen que no programan", async () => {
    const app = await crearAppPrueba({ episodios: 1, env: { ZERNIO_API_KEY: CLAVE_ZERNIO } });
    const respuesta = await app.pedir("GET", "/api/conexiones");
    const { redes, zernio } = vista(respuesta.body);
    expect(zernio.estado).toBe("listo");
    for (const nombre of ["instagram", "tiktok"]) {
      const red = redes.find((c) => c.red === nombre) as Conexion;
      expect(red.estado).toBe("listo");
      expect(red.variables.filter((v) => v.obligatoria).map((v) => v.nombre)).toEqual([
        "ZERNIO_API_KEY",
      ]);
      expect(red.notas.join(" ")).not.toMatch(/La API no programa|Solo llega al buzón/i);
    }
    // Solo el nombre de la variable, nunca su valor.
    expect(respuesta.body).not.toContain(CLAVE_ZERNIO);
  });

  it("comprobar en real lista las cuentas por red y dice cuál falta", async () => {
    const plataforma = await crearPlataforma();
    plataformas.push(plataforma);
    plataforma.cuando("zernio:cuentas", {
      cuerpo: { data: [{ id: "c1", platform: "instagram", username: "ig_falso" }] },
    });
    const app = await crearAppPrueba({
      episodios: 1,
      env: { VP_PUBLICACION: "real", ZERNIO_API_KEY: CLAVE_ZERNIO },
      publicadores: { destinos: plataforma.destinos },
    });
    const respuesta = await app.pedir("POST", "/api/conexiones/comprobar", { cuerpo: {} });
    const { zernio } = vista(respuesta.body);
    expect(zernio.cuentas).toEqual([
      { red: "instagram", ok: true, mensaje: "Zernio: Instagram conectada (@ig_falso)." },
      expect.objectContaining({ red: "tiktok", ok: false }),
    ]);
    expect(zernio.cuentas[1]?.mensaje).toMatch(/Falta conectar TikTok/);
    expect(respuesta.body).not.toContain(CLAVE_ZERNIO);
    expect(plataforma.pasos().every((paso) => paso === "zernio:cuentas")).toBe(true);
  });

  it("fuera de real no hay ninguna petición a Zernio", async () => {
    const plataforma = await crearPlataforma();
    plataformas.push(plataforma);
    const app = await crearAppPrueba({
      episodios: 1,
      env: { VP_PUBLICACION: "simulador", ZERNIO_API_KEY: CLAVE_ZERNIO },
      publicadores: { destinos: plataforma.destinos },
    });
    await app.pedir("POST", "/api/conexiones/comprobar", { cuerpo: {} });
    expect(plataforma.peticiones).toEqual([]);
  });
});
