/** Paso 6b: adaptador de Zernio, sondeo, deduplicado, limitación de TikTok y respuesta con confirmación. */
import { afterEach, describe, expect, it } from "vitest";
import type { Red } from "../../src/compartido/redes.ts";
import { abrirAlmacenSqlite, EN_MEMORIA } from "../../src/server/almacen/sqlite.ts";
import { crearCasosComentarios } from "../../src/server/casos/comentarios.ts";
import { crearClienteHttp } from "../../src/server/publicadores/http.ts";
import { crearComentariosZernio } from "../../src/server/publicadores/zernio-comentarios.ts";
import type { Almacen } from "../../src/server/puertos/almacen.ts";
import type {
  ClienteComentarios,
  LecturaComentarios,
} from "../../src/server/puertos/comentarios.ts";
import { crearLectorEntorno } from "../../src/server/puertos/entorno.ts";
import { ErrorPublicacion } from "../../src/server/puertos/publicador.ts";
import { codigoDe, crearAppPrueba } from "../apoyo/app.ts";
import { AHORA, crearEpisodio, fechaRelativa } from "../apoyo/fabricas.ts";
import { CLAVE_ZERNIO, crearPlataforma, type Plataforma } from "../apoyo/plataformas.ts";

const MINUTO = 60_000;

describe("adaptador de comentarios de Zernio (API falsa)", () => {
  let plataforma: Plataforma;
  afterEach(() => plataforma?.cerrar());

  async function cliente(env: Record<string, string> = { ZERNIO_API_KEY: CLAVE_ZERNIO }) {
    plataforma = await crearPlataforma();
    return crearComentariosZernio({
      lector: crearLectorEntorno(env),
      destinos: plataforma.destinos,
      cliente: crearClienteHttp(plataforma.destinos.origenesDePrueba),
    });
  }

  it("lee los comentarios de un tercero, sin los propios, y detecta una respuesta ya hecha", async () => {
    const zernio = await cliente();
    const lectura = await zernio.leer({ red: "instagram", postRemoto: "post-1" });
    expect(lectura.estado).toBe("ok");
    if (lectura.estado !== "ok") return;
    expect(lectura.comentarios.map((c) => c.id)).toEqual(["c-1", "c-2"]);
    // El texto llega tal cual: es la interfaz la que nunca lo pinta como HTML.
    expect(lectura.comentarios[0]).toMatchObject({
      autor: "ana_fan",
      texto: "¡Qué buen video! <img src=x onerror=alert(1)>",
      respondidoEn: null,
    });
    expect(lectura.comentarios[1]).toMatchObject({
      autor: "Beto",
      respondidoEn: "2030-01-10T12:00:00Z",
      respuesta: "¡De nada!",
    });
    const [peticion] = plataforma.de("zernio:comentarios");
    expect(peticion?.ruta).toContain("/v2/inbox/comments/post-1?accountId=cuenta-ig");
    expect(peticion?.cabeceras.authorization).toBe(`Bearer ${CLAVE_ZERNIO}`);
  });

  it("PLATFORM_LIMITATION de TikTok es una limitación explicada, no un error", async () => {
    const zernio = await cliente();
    plataforma.cuando("zernio:comentarios", {
      estado: 400,
      cuerpo: { error: { code: "PLATFORM_LIMITATION", message: "otro texto" } },
    });
    const lectura = await zernio.leer({ red: "tiktok", postRemoto: "post-9" });
    expect(lectura).toMatchObject({ estado: "limitacion" });
    expect((lectura as { mensaje: string }).mensaje).toContain("TikTok for Business");
  });

  it("401 es «sin permiso»; un 5xx lanza un error sin la clave", async () => {
    const zernio = await cliente();
    plataforma.cuando("zernio:comentarios", "401");
    expect((await zernio.leer({ red: "instagram", postRemoto: "p" })).estado).toBe("sin_permiso");
    plataforma.cuando("zernio:comentarios", "5xx");
    const error = await zernio.leer({ red: "instagram", postRemoto: "p" }).catch((e: Error) => e);
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toContain("503");
    expect((error as Error).message).not.toContain(CLAVE_ZERNIO);
  });

  it("una cuenta que pide reconectarse no consulta nada", async () => {
    const zernio = await cliente();
    plataforma.cuando("zernio:cuentas", {
      cuerpo: { data: [{ id: "cuenta-ig", platform: "instagram", needsReconnection: true }] },
    });
    const lectura = await zernio.leer({ red: "instagram", postRemoto: "p" });
    expect(lectura).toMatchObject({ estado: "sin_permiso" });
    expect(plataforma.de("zernio:comentarios")).toHaveLength(0);
  });

  it("responder envía cuenta, comentario, texto e Idempotency-Key", async () => {
    const zernio = await cliente();
    const hecho = await zernio.responder({
      red: "instagram",
      postRemoto: "post-1",
      comentarioId: "c-1",
      texto: "¡Gracias!",
      clave: "vp-respuesta-instagram:c-1",
    });
    expect(hecho.idRespuesta).toBe("r-nuevo");
    const [peticion] = plataforma.de("zernio:responder");
    expect(peticion?.metodo).toBe("POST");
    expect(peticion?.cabeceras["idempotency-key"]).toBe("vp-respuesta-instagram:c-1");
    expect(JSON.parse(peticion?.cuerpo.toString() ?? "{}")).toEqual({
      accountId: "cuenta-ig",
      commentId: "c-1",
      message: "¡Gracias!",
    });
  });

  it("responder: un 4xx es seguro; un 5xx o un corte son inciertos", async () => {
    const zernio = await cliente();
    const entrada = {
      red: "instagram" as const,
      postRemoto: "p",
      comentarioId: "c",
      texto: "hola",
      clave: "k",
    };
    plataforma.cuando("zernio:responder", "4xx");
    expect(await zernio.responder(entrada).catch((e: ErrorPublicacion) => e.tipo)).toBe("seguro");
    plataforma.cuando("zernio:responder", "5xx");
    expect(await zernio.responder(entrada).catch((e: ErrorPublicacion) => e.tipo)).toBe("incierto");
    plataforma.cuando("zernio:responder", "cortar");
    expect(await zernio.responder(entrada).catch((e: ErrorPublicacion) => e.tipo)).toBe("incierto");
  });

  it("sin ZERNIO_API_KEY no está disponible", async () => {
    expect((await cliente({})).disponible()).toBe(false);
  });
});

// ── Casos con un cliente falso ───────────────────────────────────────────────────────────────

interface Llamada {
  red: Red;
  postRemoto: string;
}

function clienteFalso(
  lectura: (entrada: Llamada) => LecturaComentarios | Error = () => ({
    estado: "ok",
    comentarios: [
      {
        id: "c-1",
        autor: "ana",
        texto: "<script>alert(1)</script>",
        creadoEn: "2030-01-09T10:00:00Z",
        respondidoEn: null,
        respuesta: null,
      },
    ],
  }),
) {
  const lecturas: Llamada[] = [];
  const respuestas: { comentarioId: string; texto: string; clave: string }[] = [];
  const cliente: ClienteComentarios & { fallar?: ErrorPublicacion } & { disponibleAhora: boolean } =
    {
      disponibleAhora: true,
      disponible() {
        return this.disponibleAhora;
      },
      async leer(entrada) {
        lecturas.push({ red: entrada.red, postRemoto: entrada.postRemoto });
        const resultado = lectura(entrada);
        if (resultado instanceof Error) throw resultado;
        return resultado;
      },
      async responder(entrada) {
        respuestas.push({
          comentarioId: entrada.comentarioId,
          texto: entrada.texto,
          clave: entrada.clave,
        });
        if (cliente.fallar) throw cliente.fallar;
        return { idRespuesta: "r-1" };
      },
    };
  return { cliente, lecturas, respuestas };
}

const publicado = (n: number, red: Red, dias = -2) =>
  crearEpisodio({
    numero: n,
    id: `ep${String(n).padStart(2, "0")}-animal-${n}`,
    fechaHora: fechaRelativa(dias),
    redes: { [red]: { estado: "publicado", idRemoto: `remoto-${n}` } },
  });

const abiertos: Almacen[] = [];
afterEach(async () => {
  for (const a of abiertos.splice(0)) await a.cerrar();
});

async function montar(
  falso = clienteFalso(),
  opciones: {
    modo?: "real" | "simulador";
    maximoPorMinuto?: number;
    episodios?: ReturnType<typeof publicado>[];
  } = {},
) {
  const almacen = abrirAlmacenSqlite({ ruta: EN_MEMORIA });
  abiertos.push(almacen);
  await almacen.transaccion(async (tx) => {
    for (const e of opciones.episodios ?? [publicado(1, "instagram")])
      await tx.episodios.insertar(e);
  });
  let ahora = AHORA;
  const avisos: string[] = [];
  const fallos = { escrituras: 0 };
  // Para forzar que falle la escritura local tras publicar.
  const almacenFallable: Almacen = {
    ...almacen,
    leer: (fn) => almacen.leer(fn),
    transaccion: (fn) => {
      if (fallos.escrituras <= 0) return almacen.transaccion(fn);
      fallos.escrituras -= 1;
      return Promise.reject(new Error("disco lleno"));
    },
  };
  const casos = crearCasosComentarios({
    modo: opciones.modo ?? "real",
    almacen: almacenFallable,
    cliente: falso.cliente,
    reloj: { ahora: () => ahora },
    entorno: {},
    avisar: (m) => avisos.push(m),
    ...(opciones.maximoPorMinuto ? { maximoPorMinuto: opciones.maximoPorMinuto } : {}),
  });
  return {
    ...falso,
    almacen,
    casos,
    avisos,
    fallos,
    avanzar: (ms: number) => {
      ahora = new Date(ahora.getTime() + ms);
    },
  };
}

describe("sondeo de comentarios", () => {
  it("guarda con su episodio, red y post remoto, y no duplica al repetir", async () => {
    const t = await montar();
    expect(await t.casos.sondear()).toBe(1);
    const [comentario] = (await t.casos.bandeja()).comentarios;
    expect(comentario).toMatchObject({
      id: "instagram:c-1",
      episodioId: "ep01-animal-1",
      red: "instagram",
      postRemoto: "remoto-1",
      leido: false,
      respondidoEn: null,
    });
    // Antes de 10 min ni pregunta; pasados, lee pero no duplica.
    t.avanzar(5 * MINUTO);
    expect(await t.casos.sondear()).toBe(0);
    expect(t.lecturas).toHaveLength(1);
    t.avanzar(6 * MINUTO);
    expect(await t.casos.sondear()).toBe(0);
    expect(t.lecturas).toHaveLength(2);
    expect((await t.casos.bandeja()).comentarios).toHaveLength(1);
  });

  it("solo mira lo publicado con id remoto, reciente y en Instagram o TikTok", async () => {
    const t = await montar(clienteFalso(), {
      episodios: [
        publicado(1, "instagram"),
        publicado(2, "youtube"),
        publicado(3, "instagram", -60),
        crearEpisodio({
          numero: 4,
          id: "ep04-animal-4",
          redes: { instagram: { estado: "programado", idRemoto: "x" } },
        }),
        publicado(5, "tiktok"),
      ],
    });
    await t.casos.sondear();
    expect(t.lecturas.map((l) => `${l.red}:${l.postRemoto}`).sort()).toEqual([
      "instagram:remoto-1",
      "tiktok:remoto-5",
    ]);
  });

  it("sin modo real, sin clave o con señal de apagado no lee nada", async () => {
    const simulador = await montar(clienteFalso(), { modo: "simulador" });
    expect(await simulador.casos.sondear()).toBe(0);
    const sinClave = await montar();
    sinClave.cliente.disponibleAhora = false;
    expect(await sinClave.casos.sondear()).toBe(0);
    const apagando = await montar();
    const control = new AbortController();
    control.abort();
    expect(await apagando.casos.sondear(control.signal)).toBe(0);
    expect(simulador.lecturas.length + sinClave.lecturas.length + apagando.lecturas.length).toBe(0);
  });

  it("PLATFORM_LIMITATION queda como estado explicado, sin error ni avisos, y no insiste en esa red", async () => {
    const t = await montar(
      clienteFalso(() => ({ estado: "limitacion", mensaje: "Reconecta con TikTok for Business." })),
      { episodios: [publicado(1, "tiktok"), publicado(2, "tiktok")] },
    );
    expect(await t.casos.sondear()).toBe(0);
    expect(t.lecturas).toHaveLength(1);
    expect(t.avisos).toEqual([]);
    const { estados } = await t.casos.bandeja();
    expect(estados).toMatchObject([
      { red: "tiktok", estado: "limitacion", mensaje: "Reconecta con TikTok for Business." },
    ]);
  });

  it("un fallo pasajero se anota por red sin secretos y el sondeo sigue", async () => {
    const t = await montar(
      clienteFalso(() => new Error("Zernio respondió 503 en C:\\Users\\demo\\x")),
    );
    expect(await t.casos.sondear()).toBe(0);
    expect(t.avisos.join(" ")).toContain("503");
    expect(t.avisos.join(" ")).not.toContain("demo");
    expect((await t.casos.bandeja()).estados[0]?.estado).toBe("error");
  });

  it("respeta el límite por minuto y retoma donde se quedó", async () => {
    const episodios = [1, 2, 3, 4].map((n) => publicado(n, "instagram", -n));
    const t = await montar(clienteFalso(), { episodios, maximoPorMinuto: 2 });
    await t.casos.sondear();
    expect(t.lecturas).toHaveLength(2);
    t.avanzar(11 * MINUTO);
    await t.casos.sondear();
    expect(t.lecturas.map((l) => l.postRemoto).sort()).toEqual([
      "remoto-1",
      "remoto-2",
      "remoto-3",
      "remoto-4",
    ]);
  });

  it("una respuesta hecha fuera de la app deja el comentario como respondido", async () => {
    const t = await montar(
      clienteFalso(() => ({
        estado: "ok",
        comentarios: [
          {
            id: "c-9",
            autor: "bea",
            texto: "hola",
            creadoEn: "2030-01-09T10:00:00Z",
            respondidoEn: "2030-01-09T12:00:00Z",
            respuesta: "¡Hola!",
          },
        ],
      })),
    );
    await t.casos.sondear();
    const { comentarios, sinResponder } = await t.casos.bandeja();
    expect(comentarios[0]).toMatchObject({
      respondidoEn: "2030-01-09T12:00:00Z",
      respuesta: "¡Hola!",
    });
    expect(sinResponder).toBe(0);
  });

  it("filtra, cuenta no leídos y los marca como leídos", async () => {
    const t = await montar();
    await t.casos.sondear();
    expect(await t.casos.contadores()).toEqual({ noLeidos: 1, sinResponder: 1 });
    expect((await t.casos.bandeja({ red: "tiktok" })).comentarios).toEqual([]);
    expect((await t.casos.bandeja({ sinResponder: true })).comentarios).toHaveLength(1);
    await t.casos.marcarLeidos(["instagram:c-1"]);
    expect((await t.casos.contadores()).noLeidos).toBe(0);
  });
});

describe("responder (acción pública)", () => {
  async function conComentario() {
    const t = await montar();
    await t.casos.sondear();
    return t;
  }

  it("exige confirmación: sin ella no se envía nada", async () => {
    const t = await conComentario();
    await expect(
      t.casos.responder("instagram:c-1", { texto: "Gracias", confirmado: false }),
    ).rejects.toMatchObject({ codigo: "datos_invalidos" });
    expect(t.respuestas).toEqual([]);
  });

  it("envía una sola vez, con Idempotency-Key fija, y no deja repetirla", async () => {
    const t = await conComentario();
    const hecho = await t.casos.responder("instagram:c-1", {
      texto: "  Gracias  ",
      confirmado: true,
    });
    expect(hecho).toMatchObject({ respuesta: "Gracias", leido: true });
    expect(t.respuestas).toEqual([
      { comentarioId: "c-1", texto: "Gracias", clave: "vp-respuesta-instagram:c-1" },
    ]);
    await expect(
      t.casos.responder("instagram:c-1", { texto: "Otra", confirmado: true }),
    ).rejects.toMatchObject({ codigo: "bloqueado" });
    expect(t.respuestas).toHaveLength(1);
    expect((await t.casos.contadores()).sinResponder).toBe(0);
    const eventos = await t.almacen.leer((tx) =>
      tx.bitacora.listar({ evento: "comentario-respondido" }),
    );
    expect(eventos.eventos).toHaveLength(1);
    expect(JSON.stringify(eventos.eventos[0]?.datos)).not.toContain("Gracias");
  });

  it("dos clics a la vez envían una sola respuesta", async () => {
    const t = await conComentario();
    const resultados = await Promise.allSettled([
      t.casos.responder("instagram:c-1", { texto: "Uno", confirmado: true }),
      t.casos.responder("instagram:c-1", { texto: "Dos", confirmado: true }),
    ]);
    expect(resultados.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(t.respuestas).toHaveLength(1);
  });

  it("si la red la rechaza, el comentario sigue sin responder y se puede reintentar", async () => {
    const t = await conComentario();
    t.cliente.fallar = new ErrorPublicacion("seguro", "Zernio respondió 400.");
    await expect(
      t.casos.responder("instagram:c-1", { texto: "Hola", confirmado: true }),
    ).rejects.toMatchObject({ codigo: "servicio_externo" });
    expect((await t.casos.contadores()).sinResponder).toBe(1);
    delete t.cliente.fallar;
    await t.casos.responder("instagram:c-1", { texto: "Hola", confirmado: true });
    expect((await t.casos.contadores()).sinResponder).toBe(0);
  });

  it("si falla la escritura local una vez, se reintenta y queda respondido", async () => {
    const t = await conComentario();
    t.fallos.escrituras = 1;
    const hecho = await t.casos.responder("instagram:c-1", { texto: "Hola", confirmado: true });
    expect(hecho.respondidoEn).not.toBeNull();
    expect(t.respuestas).toHaveLength(1);
    expect((await t.casos.contadores()).sinResponder).toBe(0);
  });

  it("si la escritura local falla dos veces, no se ofrece responder de nuevo hasta el siguiente sondeo", async () => {
    const t = await conComentario();
    t.fallos.escrituras = 2;
    await expect(
      t.casos.responder("instagram:c-1", { texto: "Hola", confirmado: true }),
    ).rejects.toThrow(/se publicó, pero no se pudo guardar/);
    expect(t.respuestas).toHaveLength(1);
    // La bandeja ya la muestra respondida y un segundo intento se rechaza sin enviar nada.
    expect((await t.casos.bandeja()).comentarios[0]?.respondidoEn).not.toBeNull();
    await expect(
      t.casos.responder("instagram:c-1", { texto: "Otra vez", confirmado: true }),
    ).rejects.toMatchObject({ codigo: "bloqueado" });
    expect(t.respuestas).toHaveLength(1);
    // El siguiente sondeo limpia la constancia: vuelve a lo que diga la plataforma.
    t.avanzar(11 * 60_000);
    await t.casos.sondear();
    expect((await t.casos.bandeja()).comentarios[0]?.respondidoEn).toBeNull();
  });

  it("un fallo incierto avisa de que reintentar no duplica", async () => {
    const t = await conComentario();
    t.cliente.fallar = new ErrorPublicacion("incierto", "No se pudo confirmar.");
    await expect(
      t.casos.responder("instagram:c-1", { texto: "Hola", confirmado: true }),
    ).rejects.toThrow(/no se duplica/);
  });

  it("no existe, o sin publicación real, no hace nada", async () => {
    const t = await conComentario();
    await expect(
      t.casos.responder("instagram:nada", { texto: "Hola", confirmado: true }),
    ).rejects.toMatchObject({ codigo: "no_encontrado" });
    const simulador = await montar(clienteFalso(), { modo: "simulador" });
    await expect(
      simulador.casos.responder("instagram:c-1", { texto: "Hola", confirmado: true }),
    ).rejects.toMatchObject({ codigo: "publicacion_desactivada" });
    expect(simulador.respuestas).toEqual([]);
  });
});

describe("API de comentarios", () => {
  async function montarApi() {
    const falso = clienteFalso();
    const t = await crearAppPrueba({
      env: { VP_PUBLICACION: "desactivada" },
      crearComentarios: (almacen, reloj) =>
        crearCasosComentarios({
          modo: "real",
          almacen,
          cliente: falso.cliente,
          reloj,
          entorno: {},
        }),
    });
    await t.almacen.transaccion((tx) =>
      tx.comentarios.guardarNuevos([
        {
          id: "instagram:c-1",
          episodioId: t.idDe(1),
          red: "instagram",
          postRemoto: "remoto-1",
          autor: "ana",
          texto: "<b>hola</b>",
          publicadoEn: "2030-01-09T10:00:00Z",
          vistoEn: "2030-01-09T10:10:00Z",
          leido: false,
          respondidoEn: null,
          respuesta: null,
        },
      ]),
    );
    return { t, falso };
  }

  it("lista, cuenta y marca como leídos", async () => {
    const { t } = await montarApi();
    const lista = await t.pedir("GET", "/api/comentarios?sinResponder=1");
    expect(lista.statusCode).toBe(200);
    expect(lista.json().comentarios[0].texto).toBe("<b>hola</b>");
    expect((await t.pedir("GET", "/api/comentarios/contadores")).json()).toEqual({
      noLeidos: 1,
      sinResponder: 1,
    });
    expect((await t.pedir("POST", "/api/comentarios/leidos", { cuerpo: {} })).statusCode).toBe(204);
    expect((await t.pedir("GET", "/api/comentarios/contadores")).json().noLeidos).toBe(0);
    expect((await t.pedir("GET", "/api/comentarios?red=nada")).statusCode).toBe(400);
  });

  it("responder: sin «confirmado» es 400; con él se envía una vez y la segunda es 409", async () => {
    const { t, falso } = await montarApi();
    const url = `/api/comentarios/${encodeURIComponent("instagram:c-1")}/responder`;
    const sin = await t.pedir("POST", url, { cuerpo: { texto: "Gracias" } });
    expect(sin.statusCode).toBe(400);
    const falsa = await t.pedir("POST", url, { cuerpo: { texto: "Gracias", confirmado: false } });
    expect(falsa.statusCode).toBe(400);
    expect(falso.respuestas).toEqual([]);

    const bien = await t.pedir("POST", url, { cuerpo: { texto: "Gracias", confirmado: true } });
    expect(bien.statusCode).toBe(200);
    expect(bien.json()).toMatchObject({ respuesta: "Gracias" });
    const otra = await t.pedir("POST", url, { cuerpo: { texto: "Gracias", confirmado: true } });
    expect(otra.statusCode).toBe(409);
    expect(codigoDe(otra)).toBe("bloqueado");
    expect(falso.respuestas).toHaveLength(1);
  });

  it("sin cliente (cualquier modo que no sea real) responder es 403", async () => {
    const t = await crearAppPrueba();
    await t.almacen.transaccion((tx) =>
      tx.comentarios.guardarNuevos([
        {
          id: "tiktok:c-1",
          episodioId: t.idDe(1),
          red: "tiktok",
          postRemoto: "r",
          autor: "a",
          texto: "t",
          publicadoEn: "2030-01-09T10:00:00Z",
          vistoEn: "2030-01-09T10:10:00Z",
          leido: false,
          respondidoEn: null,
          respuesta: null,
        },
      ]),
    );
    const respuesta = await t.pedir(
      "POST",
      `/api/comentarios/${encodeURIComponent("tiktok:c-1")}/responder`,
      {
        cuerpo: { texto: "Hola", confirmado: true },
      },
    );
    expect(respuesta.statusCode).toBe(403);
  });
});
