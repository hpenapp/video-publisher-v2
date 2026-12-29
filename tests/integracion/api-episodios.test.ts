import { rm, stat, utimes } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";
import { describe, expect, it } from "vitest";
import { REDES } from "../../src/compartido/redes.ts";
import { sha256DeMedio } from "../../src/server/casos/hashes.ts";
import { sincronizarLista } from "../../src/server/casos/lista.ts";
import type { EpisodioVista } from "../../src/server/dominio/vista.ts";
import { crearMediosDisco } from "../../src/server/medios/disco.ts";
import { codigoDe, crearAppPrueba } from "../apoyo/app.ts";
import { AHORA, fechaRelativa } from "../apoyo/fabricas.ts";
import { publicacionMd } from "../apoyo/publicacion-md.ts";
import { crearTrabajo } from "./almacen.contrato.ts";

interface Edicion {
  episodio: EpisodioVista;
  cambios: string[];
  invalidada: boolean;
}

describe("lectura", () => {
  it("lista por fecha, con la huella vigente y sin rutas absolutas", async () => {
    const { pedir, raiz } = await crearAppPrueba();
    const respuesta = await pedir("GET", "/api/episodios");
    const { episodios } = respuesta.json<{ episodios: EpisodioVista[] }>();

    expect(respuesta.statusCode).toBe(200);
    expect(episodios).toHaveLength(10);
    const fechas = episodios.map((e) => e.fechaHora);
    expect(fechas).toEqual(fechas.toSorted());
    expect(episodios[1]).toMatchObject({ aprobacionVigente: true, soloLectura: true });
    expect(episodios[8]).toMatchObject({
      soloLectura: false,
      medios: { video: true, portada: true },
    });
    expect(respuesta.body).not.toContain(path.basename(raiz.base));
    expect(respuesta.body).not.toMatch(/[A-Za-z]:\\\\/);
  });

  it("responde 404 si el episodio no existe", async () => {
    const { pedir } = await crearAppPrueba();
    for (const id of ["ep99-nada", "otra-cosa"]) {
      const respuesta = await pedir("GET", `/api/episodios/${id}`);
      expect(respuesta.statusCode).toBe(404);
      expect(codigoDe(respuesta)).toBe("no_encontrado");
    }
  });
});

describe("edición", () => {
  it("guarda, invalida la aprobación y lo registra", async () => {
    const { pedir, idDe, vista, aprobar, guardado, eventos } = await crearAppPrueba();
    expect((await aprobar(9)).statusCode).toBe(200);
    const { version } = await vista(9);

    const respuesta = await pedir("PUT", `/api/episodios/${idDe(9)}`, {
      cuerpo: { version, redes: { tiktok: { texto: "Otro texto.\r\nDos líneas." } } },
    });

    expect(respuesta.statusCode).toBe(200);
    const edicion = respuesta.json<Edicion>();
    expect(edicion).toMatchObject({ invalidada: true, cambios: ["redes.tiktok.texto"] });
    expect(edicion.episodio).toMatchObject({ version: version + 1, aprobacion: null });
    const despues = await guardado(9);
    expect(despues.redes.tiktok.texto).toBe("Otro texto.\nDos líneas.");
    expect(REDES.map((red) => despues.redes[red].estado)).toEqual(Array(4).fill("borrador"));
    expect(await eventos("edicion")).toHaveLength(1);
  });

  it("sin cambios reales no invalida, no sube la versión ni registra", async () => {
    const { pedir, idDe, vista, aprobar, eventos } = await crearAppPrueba();
    await aprobar(9);
    const antes = await vista(9);

    const respuesta = await pedir("PUT", `/api/episodios/${idDe(9)}`, {
      cuerpo: {
        version: antes.version,
        fechaHora: antes.fechaHora,
        video: antes.video,
        portada: antes.portada,
        redes: { tiktok: { texto: antes.redes.tiktok.texto } },
      },
    });

    expect(respuesta.json<Edicion>()).toMatchObject({ cambios: [], invalidada: false });
    expect(await vista(9)).toMatchObject({ version: antes.version, aprobacionVigente: true });
    expect(await eventos("edicion")).toEqual([]);
  });

  it("rechaza versión vieja, campo desconocido, título ajeno y solo lectura", async () => {
    const { pedir, idDe, guardado } = await crearAppPrueba();
    const antes = await guardado(9);
    const casos: [number, unknown, number, string][] = [
      [9, { version: 7, madeForKids: false }, 409, "version_obsoleta"],
      [9, { version: 1, sorpresa: true }, 400, "datos_invalidos"],
      [9, { version: 1, redes: { tiktok: { titulo: "No" } } }, 400, "datos_invalidos"],
      [9, { version: 1, video: "projects/nada/out/nada-v1.mp4" }, 400, "datos_invalidos"],
      [2, { version: 1, madeForKids: false }, 409, "bloqueado"],
    ];
    for (const [n, cuerpo, estado, codigo] of casos) {
      const respuesta = await pedir("PUT", `/api/episodios/${idDe(n)}`, { cuerpo });
      expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([estado, codigo]);
    }
    expect(await guardado(9)).toEqual(antes);
  });

  it("al cambiar de video recalcula el hash y las claves de idempotencia", async () => {
    const { pedir, idDe, guardado, raiz } = await crearAppPrueba();
    await raiz.escribir("projects/animal-9/out/animal-9-v2.mp4", "versión dos");
    const antes = await guardado(9);

    const respuesta = await pedir("PUT", `/api/episodios/${idDe(9)}`, {
      cuerpo: { version: 1, video: "projects/animal-9/out/animal-9-v2.mp4" },
    });

    expect(respuesta.statusCode).toBe(200);
    const despues = await guardado(9);
    expect(despues.videoSha256).not.toBe(antes.videoSha256);
    expect(despues.redes.youtube.idempotencyKey).toBe(
      `ep09-youtube-${despues.videoSha256.slice(0, 12)}`,
    );
  });
});

describe("aprobación", () => {
  it("aprueba con la huella actual", async () => {
    const { aprobar, eventos } = await crearAppPrueba();
    const respuesta = await aprobar(9);
    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.json<EpisodioVista>()).toMatchObject({
      estado: "aprobado",
      aprobacionVigente: true,
      aprobacion: { por: "local", textoDelSi: "sí" },
    });
    expect(await eventos("aprobacion")).toHaveLength(1);
  });

  it("rechaza una huella vieja y un «sí» vacío", async () => {
    const { pedir, idDe, vista, guardado } = await crearAppPrueba();
    const { huellaActual } = await vista(9);
    await pedir("PUT", `/api/episodios/${idDe(9)}`, {
      cuerpo: { version: 1, madeForKids: false },
    });
    const url = `/api/episodios/${idDe(9)}/aprobar`;

    const vieja = await pedir("POST", url, {
      cuerpo: { version: 2, huella: huellaActual, textoDelSi: "sí" },
    });
    expect([vieja.statusCode, codigoDe(vieja)]).toEqual([409, "aprobacion_invalida"]);

    const vacio = await pedir("POST", url, {
      cuerpo: { version: 2, huella: (await vista(9)).huellaActual, textoDelSi: "   " },
    });
    expect([vacio.statusCode, codigoDe(vacio)]).toEqual([400, "datos_invalidos"]);
    expect((await guardado(9)).aprobacion).toBeNull();
  });

  it("recalcula sin caché: detecta un video alterado con el mismo tamaño y fecha", async () => {
    const { pedir, idDe, vista, guardado, raiz } = await crearAppPrueba();
    const { video } = await guardado(9);
    const archivo = path.join(raiz.raiz, video);
    const fecha = new Date("2029-05-01T00:00:00Z");
    await utimes(archivo, fecha, fecha);
    const antes = await vista(9);
    const { size } = await stat(archivo);

    await raiz.escribir(video, "X".repeat(size));
    await utimes(archivo, fecha, fecha);
    // La lectura normal se fía de la caché; aprobar no.
    expect((await vista(9)).huellaActual).toBe(antes.huellaActual);
    const respuesta = await pedir("POST", `/api/episodios/${idDe(9)}/aprobar`, {
      cuerpo: { version: antes.version, huella: antes.huellaActual, textoDelSi: "sí" },
    });

    expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([409, "aprobacion_invalida"]);
    expect((await guardado(9)).aprobacion).toBeNull();
  });

  it("rechaza si falta la portada", async () => {
    const { aprobar, guardado, raiz } = await crearAppPrueba();
    const { portada } = await guardado(9);
    await rm(path.join(raiz.raiz, portada as string));

    const respuesta = await aprobar(9);
    expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([409, "aprobacion_invalida"]);
  });
});

describe("marcar y restablecer", () => {
  const url = (id: string, accion: string, red = "youtube") =>
    `/api/episodios/${id}/redes/${red}/${accion}`;

  it("exige aprobación; la URL es opcional; marca solo la red pedida", async () => {
    const { pedir, idDe, aprobar, guardado, eventos } = await crearAppPrueba();
    const marcar = (cuerpo: unknown) => pedir("POST", url(idDe(9), "marcar"), { cuerpo });

    expect(codigoDe(await marcar({ estado: "programado" }))).toBe("aprobacion_invalida");
    await aprobar(9);
    expect(codigoDe(await marcar({ estado: "publicado", url: "ftp://x" }))).toBe("datos_invalidos");
    expect((await marcar({ estado: "publicado", url: "ftp://x" })).statusCode).toBe(400);

    const respuesta = await marcar({ estado: "publicado", url: "https://ejemplo.invalid/v" });
    expect(respuesta.statusCode).toBe(200);
    expect(respuesta.json<EpisodioVista>()).toMatchObject({
      soloLectura: true,
      bloqueadoPor: ["youtube"],
    });
    const despues = await guardado(9);
    expect(despues.redes.youtube.estado).toBe("publicado");
    expect(despues.redes.tiktok.estado).toBe("aprobado");
    expect(await eventos("estado-red")).toHaveLength(1);
  });

  it("publicado sin URL es válido y conserva la que ya tenía la red", async () => {
    const { pedir, idDe, aprobar, guardado } = await crearAppPrueba();
    const marcar = (cuerpo: unknown) => pedir("POST", url(idDe(9), "marcar"), { cuerpo });
    await aprobar(9);
    expect(
      (await marcar({ estado: "programado", url: "https://ejemplo.invalid/v" })).statusCode,
    ).toBe(200);
    const respuesta = await marcar({ estado: "publicado" });
    expect(respuesta.statusCode).toBe(200);
    expect((await guardado(9)).redes.youtube).toMatchObject({
      estado: "publicado",
      url: "https://ejemplo.invalid/v",
    });
  });

  it("restablecer exige confirmación, limpia la red y abre un ciclo nuevo", async () => {
    const { pedir, idDe, guardado } = await crearAppPrueba();
    const sinConfirmar = await pedir("POST", url(idDe(2), "restablecer"), { cuerpo: {} });
    expect(sinConfirmar.statusCode).toBe(400);

    const respuesta = await pedir("POST", url(idDe(2), "restablecer"), {
      cuerpo: { confirmado: true },
    });
    expect(respuesta.statusCode).toBe(200);
    expect((await guardado(2)).redes.youtube).toMatchObject({
      estado: "aprobado",
      idRemoto: null,
      url: null,
      nota: null,
      ciclo: 2,
    });
  });

  it.each([
    ["marcar", { estado: "programado" }, "exito"],
    ["restablecer", { confirmado: true }, "descartado"],
  ])("%s cierra el trabajo incierto como %s", async (accion, cuerpo, estado) => {
    const { pedir, idDe, aprobar, crearTrabajo: crear, almacen } = await crearAppPrueba();
    await aprobar(9);
    await crear(crearTrabajo({ episodioId: idDe(9), estado: "incierto" }));

    const respuesta = await pedir("POST", url(idDe(9), accion), { cuerpo });

    expect(respuesta.statusCode).toBe(200);
    const [trabajo] = await almacen.leer((tx) => tx.trabajos.listar());
    expect(trabajo?.estado).toBe(estado);
  });

  it.each([
    ["marcar", { estado: "programado" }],
    ["restablecer", { confirmado: true }],
  ])("%s se niega con una subida en curso", async (accion, cuerpo) => {
    const { pedir, idDe, aprobar, crearTrabajo: crear } = await crearAppPrueba();
    await aprobar(9);
    await crear(crearTrabajo({ episodioId: idDe(9), estado: "en_curso" }));

    const respuesta = await pedir("POST", url(idDe(9), accion), { cuerpo });
    expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([409, "bloqueado"]);
  });

  it("una red desconocida es 404", async () => {
    const { pedir, idDe } = await crearAppPrueba();
    const respuesta = await pedir("POST", url(idDe(9), "restablecer", "vimeo"), {
      cuerpo: { confirmado: true },
    });
    expect(respuesta.statusCode).toBe(404);
  });
});

describe("creación", () => {
  const video = "out/011-drink-the-ocean/011-drink-the-ocean-v2.mp4";

  it("crea un borrador desde un video descubierto, una sola vez", async () => {
    const { pedir, raiz, eventos } = await crearAppPrueba();
    await raiz.escribir(video, "otro video");
    const cuerpo = { video, portada: null, fechaHora: fechaRelativa(30) };

    const creado = await pedir("POST", "/api/episodios", { cuerpo });
    expect(creado.statusCode).toBe(201);
    const vista = creado.json<EpisodioVista>();
    expect(vista).toMatchObject({
      id: "ep11-drink-the-ocean",
      numero: 11,
      estado: "borrador",
      siguientePaso: "corregir",
    });
    expect(vista.redes.youtube).toMatchObject({ titulo: "", texto: "", hashtags: [] });
    expect(await eventos("creacion")).toHaveLength(2);

    const repetido = await pedir("POST", "/api/episodios", { cuerpo });
    expect([repetido.statusCode, codigoDe(repetido)]).toEqual([409, "bloqueado"]);
  });

  it("rechaza rutas que no se descubrieron", async () => {
    const { pedir } = await crearAppPrueba();
    for (const cuerpo of [
      { video: "../fuera.mp4", portada: null, fechaHora: fechaRelativa(30) },
      { video: "C:/Windows/x.mp4", portada: null, fechaHora: fechaRelativa(30) },
    ]) {
      const respuesta = await pedir("POST", "/api/episodios", { cuerpo });
      expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([400, "datos_invalidos"]);
    }
  });
});

describe("video de otro episodio", () => {
  it("PUT responde 409 igual que POST y no cambia nada", async () => {
    const { pedir, idDe, guardado } = await crearAppPrueba();
    const antes = await guardado(9);

    const respuesta = await pedir("PUT", `/api/episodios/${idDe(9)}`, {
      cuerpo: { version: 1, video: (await guardado(10)).video },
    });

    expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([409, "bloqueado"]);
    expect(await guardado(9)).toEqual(antes);
  });
});

describe("video ausente del disco", () => {
  it("reenviar el mismo video no impide editar los textos", async () => {
    const { pedir, idDe, guardado, raiz } = await crearAppPrueba();
    const antes = await guardado(9);
    await rm(path.join(raiz.raiz, antes.video));

    const respuesta = await pedir("PUT", `/api/episodios/${idDe(9)}`, {
      cuerpo: { version: 1, video: antes.video, redes: { tiktok: { texto: "Texto nuevo." } } },
    });

    expect(respuesta.statusCode).toBe(200);
    const despues = await guardado(9);
    expect(despues.redes.tiktok.texto).toBe("Texto nuevo.");
    expect(despues.videoSha256).toBe(antes.videoSha256);
  });
});

describe("secretos guardados en una publicación", () => {
  it("nota y ultimoError salen enmascarados", async () => {
    const secreto = "clave-inventada-987654";
    const {
      pedir,
      almacen,
      crearTrabajo: crear,
      idDe,
    } = await crearAppPrueba({
      env: { META_PAGE_ACCESS_TOKEN: secreto },
    });
    await almacen.transaccion(async (tx) => {
      const episodio = await tx.episodios.obtener(idDe(9));
      if (!episodio) throw new Error("Falta el episodio.");
      episodio.redes.facebook.nota = "Mira https://x.invalid/?access_token=abc123secreto";
      episodio.redes.facebook.ultimoError = `Rechazado: ${secreto}`;
      await tx.episodios.actualizar(episodio, episodio.version);
    });
    await crear(
      crearTrabajo({ episodioId: idDe(9), red: "facebook", error: "access_token=def456secreto" }),
    );

    for (const url of ["/api/episodios", `/api/episodios/${idDe(9)}`]) {
      const { body } = await pedir("GET", url);
      expect(body).toContain("access_token=***");
      expect(body).toContain("Rechazado: ***");
      for (const privado of [secreto, "abc123secreto", "def456secreto"]) {
        expect(body).not.toContain(privado);
      }
    }
  });
});

describe("archivo ilegible", () => {
  it.each(["EBUSY", "EACCES", "ENOENT"])(
    "un %s a media lectura no tumba el listado ni el resumen",
    async (code) => {
      const roto = "projects/animal-9/out/animal-9-v1.mp4";
      const fallo = () => Object.assign(new Error(code), { code, errno: -1, syscall: "read" });
      const { pedir, idDe } = await crearAppPrueba({
        envolverMedios: (medios) => ({
          ...medios,
          abrir: async (ruta, rango) =>
            ruta === roto
              ? new Readable({
                  read() {
                    this.destroy(fallo());
                  },
                })
              : medios.abrir(ruta, rango),
        }),
      });

      const lista = await pedir("GET", "/api/episodios");
      expect(lista.statusCode).toBe(200);
      const { episodios } = lista.json<{ episodios: EpisodioVista[] }>();
      expect(episodios.filter((e) => !e.medios.video).map((e) => e.id)).toEqual([idDe(9)]);
      expect((await pedir("GET", "/api/resumen")).statusCode).toBe(200);
    },
  );
});

describe("eliminar", () => {
  const eliminar = (id: string) => `/api/episodios/${id}/eliminar`;
  const confirmado = { cuerpo: { confirmado: true } };

  it("elimina borrador y aprobado, respalda antes y lo registra", async () => {
    const respaldos: string[] = [];
    const { pedir, idDe, aprobar, eventos } = await crearAppPrueba({
      // La base de pruebas vive en memoria: se observa la petición de respaldo.
      envolver: (almacen) => ({
        ...almacen,
        respaldar: (etiqueta) => {
          respaldos.push(etiqueta);
          return almacen.respaldar(etiqueta);
        },
      }),
    });
    expect((await aprobar(9)).statusCode).toBe(200);

    for (const n of [9, 10]) {
      const respuesta = await pedir("POST", eliminar(idDe(n)), confirmado);
      expect(respuesta.statusCode).toBe(200);
      expect(respuesta.json()).toEqual({ id: idDe(n), numero: n });
      expect((await pedir("GET", `/api/episodios/${idDe(n)}`)).statusCode).toBe(404);
    }

    const lista = (await pedir("GET", "/api/episodios")).json<{ episodios: EpisodioVista[] }>();
    expect(lista.episodios).toHaveLength(8);
    expect(lista.episodios.map((e) => e.id)).not.toContain(idDe(9));
    expect(respaldos).toEqual(["antes-de-eliminar", "antes-de-eliminar"]);
    expect((await eventos("eliminacion")).map((e) => e.episodioId).toSorted()).toEqual(
      [idDe(9), idDe(10)].toSorted(),
    );
  });

  it("bloquea lo que está en alguna red o tiene un trabajo abierto", async () => {
    const respaldos: string[] = [];
    const app = await crearAppPrueba({
      envolver: (almacen) => ({
        ...almacen,
        respaldar: (etiqueta) => {
          respaldos.push(etiqueta);
          return almacen.respaldar(etiqueta);
        },
      }),
    });
    const { pedir, idDe, guardado, almacen, crearTrabajo: encolar, eventos } = app;
    const enRed = [
      { estado: "programado" },
      { estado: "publicado" },
      { estado: "error" },
      { idRemoto: "abc" },
    ] as const;
    for (const cambios of enRed) {
      const episodio = await guardado(9);
      await almacen.transaccion((tx) =>
        tx.episodios.actualizar(
          {
            ...episodio,
            redes: { ...episodio.redes, youtube: { ...episodio.redes.youtube, ...cambios } },
          },
          episodio.version,
        ),
      );
      const respuesta = await pedir("POST", eliminar(idDe(9)), confirmado);
      expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([409, "bloqueado"]);
      await almacen.transaccion((tx) => tx.episodios.actualizar(episodio, episodio.version + 1));
    }

    await encolar(crearTrabajo({ episodioId: idDe(10) }));
    const respuesta = await pedir("POST", eliminar(idDe(10)), confirmado);
    expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([409, "bloqueado"]);

    expect(await guardado(9)).toBeTruthy();
    expect(await guardado(10)).toBeTruthy();
    expect(respaldos).toEqual([]);
    expect(await eventos("eliminacion")).toEqual([]);
  });

  it("exige confirmación, un episodio existente y sesión", async () => {
    const { pedir, idDe, guardado } = await crearAppPrueba();
    for (const cuerpo of [{}, { confirmado: false }, { confirmado: true, otra: 1 }]) {
      const respuesta = await pedir("POST", eliminar(idDe(9)), { cuerpo });
      expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([400, "datos_invalidos"]);
    }
    const inexistente = await pedir("POST", eliminar("ep99-nada"), confirmado);
    expect([inexistente.statusCode, codigoDe(inexistente)]).toEqual([404, "no_encontrado"]);
    expect(await guardado(9)).toBeTruthy();

    const conClave = await crearAppPrueba({
      env: { VP_ACCESO_CLAVE: "clave-de-prueba-larga-1234" },
    });
    const sinSesion = await conClave.pedir("POST", eliminar(conClave.idDe(9)), confirmado);
    expect(sinSesion.statusCode).toBe(401);
    expect(await conClave.guardado(9)).toBeTruthy();
  });

  it("tras eliminar, la carpeta regenerada vuelve a entrar desde la lista", async () => {
    const app = await crearAppPrueba({ episodios: 1 });
    const { pedir, raiz, almacen } = app;
    await almacen.transaccion((tx) => tx.ajustes.guardar("modo", "independiente"));
    const medios = crearMediosDisco(raiz.raiz);
    const sincronizar = () =>
      sincronizarLista(
        {
          almacen,
          medios,
          hash: (ruta) => sha256DeMedio(medios, ruta),
          reloj: { ahora: () => AHORA },
        },
        { aplicar: true },
      );
    const generar = async (carpeta: string, marca: string) => {
      await raiz.escribir(`out/${carpeta}/${carpeta}-v1.mp4`, `video ${marca}`);
      await raiz.escribir(`out/${carpeta}/portada-${carpeta}-1080x1920.png`, `portada ${marca}`);
      await raiz.escribir(`out/${carpeta}/publicacion.md`, publicacionMd(5));
    };
    const aceptar = (id: string) =>
      pedir("POST", `/api/entrantes/${id}/aceptar`, {
        cuerpo: { fechaHora: "2030-04-01T09:30:00-06:00" },
      });

    await generar("005-viejo", "viejo");
    await sincronizar();
    expect((await aceptar("ep05-viejo")).statusCode).toBe(200);
    expect((await pedir("POST", eliminar("ep05-viejo"), confirmado)).statusCode).toBe(200);
    expect(await almacen.leer((tx) => tx.entrantes.listar())).toEqual([]);

    await rm(path.join(raiz.raiz, "out", "005-viejo"), { recursive: true });
    await generar("005-nuevo", "nuevo");
    const resultado = await sincronizar();

    expect(resultado).toMatchObject({ nuevos: ["ep05-nuevo"], porRevisar: 1, errores: [] });
    expect((await aceptar("ep05-nuevo")).statusCode).toBe(200);
    expect((await pedir("GET", "/api/episodios/ep05-nuevo")).json()).toMatchObject({
      numero: 5,
      video: "out/005-nuevo/005-nuevo-v1.mp4",
      portada: "out/005-nuevo/portada-005-nuevo-1080x1920.png",
    });
  });
});
