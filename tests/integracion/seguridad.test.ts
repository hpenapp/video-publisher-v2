import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { urlServidor } from "../../src/server/seguridad/origen.ts";
import { codigoDe, crearAppPrueba, type OpcionesApp, ORIGEN } from "../apoyo/app.ts";

const CLAVE = "clave inventada muy larga";

describe("host, origen y cuerpo", () => {
  it("rechaza un Host ajeno, también en rutas públicas e inexistentes", async () => {
    const { pedir } = await crearAppPrueba({ episodios: 1 });
    for (const host of ["malo.example", "127.0.0.1:9999", "127.0.0.1:5173"]) {
      for (const url of ["/api/salud", "/api/episodios", "/nada"]) {
        const respuesta = await pedir("GET", url, { cabeceras: { host } });
        expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([403, "origen_prohibido"]);
      }
    }
    expect(
      (await pedir("GET", "/api/salud", { cabeceras: { host: "localhost:8790" } })).json(),
    ).toEqual({ ok: true });
  });

  it("admite VP_HOSTS_PERMITIDOS y, solo con --dev, el puerto de Vite", async () => {
    const extra = await crearAppPrueba({
      episodios: 1,
      env: { VP_HOSTS_PERMITIDOS: "equipo.local:8790" },
    });
    const conExtra = await extra.pedir("GET", "/api/salud", {
      cabeceras: { host: "equipo.local:8790" },
    });
    expect(conExtra.statusCode).toBe(200);

    const dev = await crearAppPrueba({ episodios: 1, dev: true });
    const respuesta = await dev.pedir("POST", "/api/alertas/descartar", {
      cuerpo: { clave: "x" },
      cabeceras: { host: "localhost:5173", origin: "http://localhost:5173" },
    });
    expect(respuesta.statusCode).toBe(204);
  });

  it.each(["POST", "PUT", "DELETE"] as const)("%s exige un Origin permitido", async (metodo) => {
    const { pedir, almacen } = await crearAppPrueba({ episodios: 1 });
    for (const origin of [undefined, "null", "http://malo.example", `${ORIGEN}.malo.example`]) {
      const respuesta = await pedir(metodo, "/api/alertas/descartar", {
        cuerpo: { clave: "x" },
        cabeceras: { origin },
      });
      expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([403, "origen_prohibido"]);
    }
    expect(await almacen.leer((tx) => tx.alertas.descartadas())).toEqual(new Set());
  });

  it("exige application/json en POST y PUT", async () => {
    const { pedir } = await crearAppPrueba({ episodios: 1 });
    for (const tipo of [undefined, "text/plain", "application/x-www-form-urlencoded"]) {
      const respuesta = await pedir("POST", "/api/alertas/descartar", {
        cuerpo: '{"clave":"x"}',
        cabeceras: { "content-type": tipo },
      });
      expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([415, "tipo_no_soportado"]);
    }
  });

  it("limita el cuerpo a 256 KB y rechaza JSON roto", async () => {
    const { pedir } = await crearAppPrueba({ episodios: 1 });
    const grande = await pedir("POST", "/api/alertas/descartar", {
      cuerpo: { clave: "x".repeat(256 * 1024) },
    });
    expect([grande.statusCode, codigoDe(grande)]).toEqual([413, "cuerpo_demasiado_grande"]);

    const roto = await pedir("POST", "/api/alertas/descartar", { cuerpo: "{roto" });
    expect([roto.statusCode, codigoDe(roto)]).toEqual([400, "datos_invalidos"]);
  });

  it("envía la CSP exacta y las cabeceras previstas, sin CORS", async () => {
    const { pedir } = await crearAppPrueba({ episodios: 1 });
    for (const respuesta of [
      await pedir("GET", "/api/salud", { cabeceras: { origin: "http://malo.example" } }),
      await pedir("GET", "/api/salud", { cabeceras: { host: "malo.example" } }),
      await pedir("GET", "/nada"),
    ]) {
      const csp = String(respuesta.headers["content-security-policy"]);
      expect(csp.split(";").map((d) => d.trim())).toEqual([
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "media-src 'self' blob:",
        "connect-src 'self'",
        "font-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ]);
      expect(csp).not.toContain("upgrade-insecure-requests");
      expect(respuesta.headers["x-content-type-options"]).toBe("nosniff");
      expect(respuesta.headers["referrer-policy"]).toBe("no-referrer");
      for (const ausente of [
        "strict-transport-security",
        "cross-origin-opener-policy",
        "origin-agent-cluster",
        "access-control-allow-origin",
      ]) {
        expect(respuesta.headers[ausente]).toBeUndefined();
      }
    }
  });
});

describe("sesión", () => {
  const montar = (opciones: OpcionesApp = {}) =>
    crearAppPrueba({ episodios: 1, env: { VP_ACCESO_CLAVE: CLAVE }, ...opciones });
  type Prueba = Awaited<ReturnType<typeof montar>>;
  const entrar = (pedir: Prueba["pedir"], clave = CLAVE) =>
    pedir("POST", "/api/sesion", { cuerpo: { clave } });
  const cookieDe = (respuesta: Awaited<ReturnType<typeof entrar>>) =>
    String(respuesta.headers["set-cookie"]).split(";")[0] as string;

  it("sin clave todo es del usuario local", async () => {
    const { pedir } = await crearAppPrueba({ episodios: 1 });
    expect((await pedir("GET", "/api/sesion")).json()).toEqual({ requerida: false, activa: true });
    expect((await pedir("GET", "/api/episodios")).statusCode).toBe(200);
    const respuesta = await entrar(pedir);
    expect(respuesta.headers["set-cookie"]).toBeUndefined();
  });

  it("con clave protege /api y /media, salvo salud y sesión", async () => {
    const { pedir, idDe } = await montar();
    for (const url of [
      "/api/episodios",
      "/api/config",
      "/api/nada",
      "/api",
      "/%61pi/episodios",
      "/API/episodios",
      `/media/${idDe(1)}/video`,
      "/media/..%2f..%2f",
    ]) {
      const respuesta = await pedir("GET", url);
      expect([url, respuesta.statusCode]).toEqual([url, 401]);
      expect(codigoDe(respuesta)).toBe("sin_sesion");
    }
    const mutacion = await pedir("POST", "/api/alertas/descartar", { cuerpo: { clave: "x" } });
    expect(mutacion.statusCode).toBe(401);
    expect((await pedir("GET", "/api/salud")).statusCode).toBe(200);
    expect((await pedir("GET", "/api/sesion")).json()).toEqual({ requerida: true, activa: false });
  });

  it("entra con la clave correcta: cookie estricta y en la base solo su hash", async () => {
    const { pedir, idDe, almacen, log } = await montar();
    const mala = await entrar(pedir, `${CLAVE}.`);
    expect([mala.statusCode, codigoDe(mala)]).toEqual([401, "sin_sesion"]);
    expect(mala.headers["set-cookie"]).toBeUndefined();

    const buena = await entrar(pedir);
    expect(buena.statusCode).toBe(200);
    const [par = "", ...atributos] = String(buena.headers["set-cookie"]).split("; ");
    expect(atributos.sort()).toEqual(["HttpOnly", "Max-Age=43200", "Path=/", "SameSite=Strict"]);
    const [nombre, token = ""] = par.split("=");
    expect(nombre).toBe("vp_sesion");
    expect(Buffer.from(token, "base64url")).toHaveLength(32);

    const hash = createHash("sha256").update(token).digest("hex");
    expect(await almacen.leer((tx) => tx.sesiones.obtener(hash))).not.toBeNull();
    expect(await almacen.leer((tx) => tx.sesiones.obtener(token))).toBeNull();

    const cabeceras = { cookie: par };
    expect((await pedir("GET", "/api/episodios", { cabeceras })).statusCode).toBe(200);
    expect((await pedir("GET", `/media/${idDe(1)}/video`, { cabeceras })).statusCode).toBe(200);
    expect(log.join("")).not.toContain(token);
    expect(log.join("")).not.toContain(CLAVE);
  });

  it("caduca a las 12 horas", async () => {
    const { pedir, avanzar } = await montar();
    const cabeceras = { cookie: cookieDe(await entrar(pedir)) };
    avanzar(12 * 60 * 60 * 1000 - 1000);
    expect((await pedir("GET", "/api/episodios", { cabeceras })).statusCode).toBe(200);
    avanzar(1000);
    expect((await pedir("GET", "/api/episodios", { cabeceras })).statusCode).toBe(401);
  });

  it("al salir la cookie deja de valer", async () => {
    const { pedir } = await montar();
    const cabeceras = { cookie: cookieDe(await entrar(pedir)) };
    const salida = await pedir("DELETE", "/api/sesion", { cabeceras });
    expect(salida.json()).toEqual({ requerida: true, activa: false });
    expect(String(salida.headers["set-cookie"])).toContain("vp_sesion=;");
    expect((await pedir("GET", "/api/episodios", { cabeceras })).statusCode).toBe(401);
  });

  it("corta el sexto intento en un minuto y solo limita el login", async () => {
    const { pedir } = await montar();
    for (let intento = 1; intento <= 5; intento += 1) {
      expect((await entrar(pedir, "incorrecta")).statusCode).toBe(401);
    }
    const sexto = await entrar(pedir);
    expect([sexto.statusCode, codigoDe(sexto)]).toEqual([429, "demasiados_intentos"]);
    for (let n = 0; n < 8; n += 1) {
      expect((await pedir("GET", "/api/sesion")).statusCode).toBe(200);
    }
  });
});

describe("errores internos", () => {
  const SECRETO = "token-falso-123456789";

  it("un 500 no muestra el secreto ni rutas, ni en la respuesta ni en el log", async () => {
    const { pedir, log } = await crearAppPrueba({
      episodios: 1,
      env: { VP_ACCESO_CLAVE: SECRETO },
      envolver: (almacen) => ({
        ...almacen,
        leer: async () => {
          // El secreto va antes de la ruta: si fuera después, `sinRutas` se lo llevaría.
          throw new Error(`Fallo con ${SECRETO} en C:\\datos\\base.sqlite`);
        },
      }),
    });
    const respuesta = await pedir("GET", "/api/episodios?access_token=otro-secreto", {
      cabeceras: { cookie: "vp_sesion=cookie-privada" },
    });

    expect(respuesta.statusCode).toBe(500);
    expect(respuesta.json()).toEqual({
      error: { codigo: "interno", mensaje: "Ocurrió un error interno." },
    });
    const registrado = log.join("");
    expect(registrado).toContain("Error interno");
    expect(registrado).toContain("Fallo con *** en [ruta]");
    expect(registrado).not.toMatch(/[A-Za-z]:[/\\]/);
    for (const privado of [SECRETO, "otro-secreto", "cookie-privada"]) {
      expect(registrado).not.toContain(privado);
      expect(respuesta.body).not.toContain(privado);
    }
  });

  it("un secreto escrito en la URL no llega al log", async () => {
    const { pedir, log } = await crearAppPrueba({
      episodios: 1,
      env: { VP_ACCESO_CLAVE: SECRETO },
    });
    await pedir("GET", `/api/episodios/${SECRETO}`);
    expect(log.join("")).toContain("/api/episodios/***");
    expect(log.join("")).not.toContain(SECRETO);
  });
});

describe("VP_HOST=::1", () => {
  it("admite [::1] como Host y Origin solo si se escucha ahí", async () => {
    const cabeceras = { host: "[::1]:8790", origin: "http://[::1]:8790" };
    const peticion = { cuerpo: { clave: "x" }, cabeceras };
    const ipv6 = await crearAppPrueba({ episodios: 1, env: { VP_HOST: "::1" } });
    expect((await ipv6.pedir("POST", "/api/alertas/descartar", peticion)).statusCode).toBe(204);
    const ipv4 = await crearAppPrueba({ episodios: 1 });
    expect((await ipv4.pedir("POST", "/api/alertas/descartar", peticion)).statusCode).toBe(403);
  });

  it.each([
    ["::1", "http://[::1]:8790"],
    ["127.0.0.1", "http://127.0.0.1:8790"],
    ["localhost", "http://localhost:8790"],
    ["192.168.1.20", "http://192.168.1.20:8790"],
    ["0.0.0.0", "http://127.0.0.1:8790"],
  ])("muestra la dirección de %s como %s", (host, url) => {
    expect(urlServidor(host, 8790)).toBe(url);
  });
});

describe("interfaz compilada", () => {
  const dirWeb: NonNullable<OpcionesApp["dirWeb"]> = async (raiz) => {
    const web = path.join(raiz.base, "web");
    await mkdir(web, { recursive: true });
    await writeFile(path.join(web, "index.html"), "<title>interfaz</title>");
    await writeFile(path.join(web, "tema.js"), "// tema");
    return web;
  };

  it("sirve los archivos y devuelve index.html a las rutas de página", async () => {
    const { pedir } = await crearAppPrueba({ episodios: 1, dirWeb });
    for (const url of ["/", "/estudio", "/estudio/ep01-animal-1?red=youtube"]) {
      const respuesta = await pedir("GET", url);
      expect([url, respuesta.statusCode]).toEqual([url, 200]);
      expect(respuesta.body).toContain("interfaz");
    }
    expect((await pedir("GET", "/tema.js")).body).toBe("// tema");
  });

  it("no la usa para /api, /media, archivos ausentes ni travesías", async () => {
    const { pedir } = await crearAppPrueba({ episodios: 1, dirWeb });
    for (const url of ["/api/nada", "/media/nada", "/falta.js", "/..%2f..%2fcontent-creator"]) {
      const respuesta = await pedir("GET", url);
      expect([403, 404]).toContain(respuesta.statusCode);
      expect(respuesta.body).not.toContain("interfaz");
      expect(respuesta.body).not.toMatch(/[A-Za-z]:[\\/]/);
    }
  });

  it("sin interfaz compilada responde 404", async () => {
    const { pedir } = await crearAppPrueba({ episodios: 1 });
    expect((await pedir("GET", "/estudio")).statusCode).toBe(404);
  });
});
