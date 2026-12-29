/** Cliente de publicaciones externas de Zernio contra una API falsa en `127.0.0.1`. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crearClienteExternos } from "../../src/server/publicadores/indice.ts";
import { crearLectorEntorno } from "../../src/server/puertos/entorno.ts";
import { CLAVE_ZERNIO, crearPlataforma, type Plataforma } from "../apoyo/plataformas.ts";

let plataforma: Plataforma;
beforeEach(async () => {
  plataforma = await crearPlataforma();
});
afterEach(() => plataforma.cerrar());

function cliente(env: Record<string, string> = { ZERNIO_API_KEY: CLAVE_ZERNIO }) {
  const creado = crearClienteExternos({
    modo: "real",
    lector: crearLectorEntorno(env),
    destinos: plataforma.destinos,
  });
  if (!creado) throw new Error("falta el cliente");
  return creado;
}

describe("modos", () => {
  it("desactivada no tiene cliente y el simulador responde sin red", async () => {
    const lector = crearLectorEntorno({});
    expect(crearClienteExternos({ modo: "desactivada", lector })).toBeNull();
    const simulado = crearClienteExternos({ modo: "simulador", lector });
    expect(simulado?.disponible()).toBe(true);
    expect((await simulado?.listar("tiktok"))?.length).toBeGreaterThan(0);
    expect(await simulado?.sincronizar("instagram")).toBe(true);
    expect(plataforma.peticiones).toHaveLength(0);
  });
  it("en real solo está disponible con ZERNIO_API_KEY", () => {
    expect(cliente().disponible()).toBe(true);
    expect(cliente({}).disponible()).toBe(false);
  });
});

describe("listar", () => {
  it("lee los campos reales de Instagram y TikTok", async () => {
    const posts = await cliente().listar("instagram");
    expect(posts).toEqual([
      {
        id: "ext-1",
        red: "instagram",
        platformPostId: "17900000000000001",
        url: "https://www.instagram.com/reel/ABC123/",
        texto: "Episodio de ejemplo publicado desde el teléfono",
        publicadoEn: "2030-01-19T21:00:00.000Z",
      },
    ]);
    const [peticion] = plataforma.de("zernio:externos");
    expect(peticion?.ruta).toContain("/v2/accounts/cuenta-ig/external-posts?limit=100");
    expect(peticion?.cabeceras.authorization).toBe(`Bearer ${CLAVE_ZERNIO}`);
    expect((await cliente().listar("tiktok"))[0]?.red).toBe("tiktok");
    expect(plataforma.de("zernio:externos")[1]?.ruta).toContain("/accounts/cuenta-tt/");
  });
  it("descarta URLs que no son http(s) y tolera campos ausentes", async () => {
    plataforma.cuando("zernio:externos", {
      cuerpo: {
        data: [
          { id: "a", platformPostUrl: "javascript:alert(1)" },
          { sinId: true },
          { id: "b", platformPostUrl: "http://x.example/1", content: null },
        ],
      },
    });
    const posts = await cliente().listar("instagram");
    expect(posts.map((p) => [p.id, p.url, p.texto])).toEqual([
      ["a", null, ""],
      ["b", "http://x.example/1", ""],
    ]);
  });
  it("pagina por cursor, con tope y sin bucles", async () => {
    plataforma.cuando(
      "zernio:externos",
      { cuerpo: { data: [{ id: "p1" }], pagination: { nextCursor: "c2" } } },
      { cuerpo: { data: [{ id: "p2" }], pagination: { nextCursor: "c3" } } },
      { cuerpo: { data: [{ id: "p3" }], pagination: { nextCursor: "c3" } } },
    );
    const posts = await cliente().listar("instagram");
    expect(posts.map((p) => p.id)).toEqual(["p1", "p2", "p3"]);
    const rutas = plataforma.de("zernio:externos").map((p) => p.ruta);
    expect(rutas[1]).toContain("cursor=c2");
    expect(rutas[2]).toContain("cursor=c3");
    expect(rutas).toHaveLength(3);
  });
  it("no pasa de 5 páginas", async () => {
    let n = 0;
    plataforma.cuando("zernio:externos", {
      get cuerpo() {
        n += 1;
        return { data: [], pagination: { nextCursor: `c${n}` } };
      },
    });
    await cliente().listar("instagram");
    expect(plataforma.de("zernio:externos")).toHaveLength(5);
  });
  it("sin cuenta conectada devuelve []", async () => {
    plataforma.cuando("zernio:cuentas", { cuerpo: { data: [] } });
    expect(await cliente().listar("instagram")).toEqual([]);
    expect(plataforma.de("zernio:externos")).toHaveLength(0);
  });
  it("acepta el id de cuenta como `_id`", async () => {
    plataforma.cuando("zernio:cuentas", {
      cuerpo: { data: [{ _id: "otra-cuenta", platform: "instagram" }] },
    });
    await cliente().listar("instagram");
    expect(plataforma.de("zernio:externos")[0]?.ruta).toContain("/accounts/otra-cuenta/");
  });
});

describe("caché de cuentas", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("instagram y tiktok comparten una sola llamada a /accounts", async () => {
    const unico = cliente();
    await unico.listar("instagram");
    await unico.listar("tiktok");
    await unico.sincronizar("tiktok");
    expect(plataforma.de("zernio:cuentas")).toHaveLength(1);
    expect(plataforma.de("zernio:externos")[1]?.ruta).toContain("/accounts/cuenta-tt/");
  });
  it("vuelve a preguntar a los 10 minutos", async () => {
    const inicio = Date.now();
    const reloj = vi.spyOn(Date, "now").mockReturnValue(inicio);
    const unico = cliente();
    await unico.listar("instagram");
    reloj.mockReturnValue(inicio + 10 * 60_000 - 1);
    await unico.listar("instagram");
    expect(plataforma.de("zernio:cuentas")).toHaveLength(1);
    reloj.mockReturnValue(inicio + 10 * 60_000);
    await unico.listar("instagram");
    expect(plataforma.de("zernio:cuentas")).toHaveLength(2);
  });
  it("cambiar la clave invalida lo guardado", async () => {
    const env = { ZERNIO_API_KEY: CLAVE_ZERNIO };
    const unico = cliente(env);
    await unico.listar("instagram");
    env.ZERNIO_API_KEY = `${CLAVE_ZERNIO}-otra`;
    await unico.listar("instagram");
    expect(plataforma.de("zernio:cuentas")).toHaveLength(2);
  });
  it("un fallo no se guarda y con la cuenta guardada tampoco se filtra nada", async () => {
    const unico = cliente();
    plataforma.cuando("zernio:cuentas", "5xx");
    await expect(unico.listar("instagram")).rejects.toThrow();
    plataforma.cuando("zernio:cuentas", {
      cuerpo: { data: [{ id: "cuenta-ig", platform: "instagram" }] },
    });
    await unico.listar("instagram");
    expect(plataforma.de("zernio:cuentas")).toHaveLength(2);
    plataforma.cuando("zernio:externos", "5xx");
    const error = await unico.listar("instagram").then(
      () => null,
      (e: unknown) => e as Error,
    );
    expect(error).toBeInstanceOf(Error);
    expect(error?.message).not.toContain(CLAVE_ZERNIO);
    expect(error?.message).not.toContain("cuenta-ig");
    expect(plataforma.de("zernio:cuentas")).toHaveLength(2);
  });
});

describe("sincronizar", () => {
  it("manda POST con Idempotency-Key y acepta 202", async () => {
    expect(await cliente().sincronizar("instagram")).toBe(true);
    const [peticion] = plataforma.de("zernio:externos-sync");
    expect(peticion?.metodo).toBe("POST");
    expect(peticion?.ruta).toContain("/v2/accounts/cuenta-ig/external-posts/syncs");
    expect(peticion?.cabeceras["idempotency-key"]).toMatch(/^[0-9a-f-]{36}$/);
    expect(peticion?.cabeceras["content-type"]).toBe("application/json");
    expect(peticion?.cuerpo.toString()).toBe("{}");
  });
  it("sin cuenta conectada devuelve false", async () => {
    plataforma.cuando("zernio:cuentas", { cuerpo: { data: [] } });
    expect(await cliente().sincronizar("tiktok")).toBe(false);
    expect(plataforma.de("zernio:externos-sync")).toHaveLength(0);
  });
});

describe("fallos sin fuga de secretos", () => {
  const pasos = ["zernio:cuentas", "zernio:externos", "zernio:externos-sync"] as const;

  it.each(pasos.flatMap((paso) => ["401", "4xx", "5xx"].map((accion) => [paso, accion] as const)))(
    "%s con %s",
    async (paso, accion) => {
      plataforma.cuando(paso, accion as "401" | "4xx" | "5xx");
      const llamada = () =>
        paso === "zernio:externos-sync"
          ? cliente().sincronizar("instagram")
          : cliente().listar("instagram");
      const error = await llamada().then(
        () => null,
        (e: unknown) => e as Error,
      );
      expect(error).toBeInstanceOf(Error);
      expect(error?.message).not.toContain(CLAVE_ZERNIO);
      expect(error?.message).not.toContain("cuenta-ig");
      expect(error?.message).not.toContain(plataforma.origen);
    },
  );
  it("402 y 403 dan un mensaje claro", async () => {
    plataforma.cuando("zernio:externos", { estado: 402, cuerpo: { error: { code: "PLAN" } } });
    await expect(cliente().listar("instagram")).rejects.toThrow(/plan/);
    plataforma.cuando("zernio:externos", { estado: 403, cuerpo: {} });
    await expect(cliente().listar("instagram")).rejects.toThrow(/ZERNIO_API_KEY/);
  });
  it("sin clave falla con un mensaje claro", async () => {
    await expect(cliente({}).listar("instagram")).rejects.toThrow(/ZERNIO_API_KEY/);
  });
});
