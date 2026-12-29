/** Zernio de punta a punta con una API falsa: programar, sondear, restablecer (plan, paso 2). */
import { describe, expect, it } from "vitest";
import type { Red } from "../../src/compartido/redes.ts";
import { crearRecolectorMetricas } from "../../src/server/casos/metricas.ts";
import {
  crearSondeoRemoto,
  INTERVALO_CERCA_MS,
  INTERVALO_LEJOS_MS,
  intervaloDeSondeo,
  LEJOS_MS,
} from "../../src/server/casos/sondeo-remoto.ts";
import { motivoDeElegibilidad } from "../../src/server/dominio/elegibilidad.ts";
import type { EpisodioVista } from "../../src/server/dominio/vista.ts";
import { crearPublicadores } from "../../src/server/publicadores/indice.ts";
import { crearLectorEntorno } from "../../src/server/puertos/entorno.ts";
import { AHORA, crearEpisodio } from "../apoyo/fabricas.ts";
import { CLAVE_ZERNIO, crearPlataforma, type Plataforma, SECRETOS } from "../apoyo/plataformas.ts";
import { montarPublicacion } from "../apoyo/publicacion.ts";

const MINUTO = 60_000;

async function montar(opciones: { maximoPorMinuto?: number; conYoutube?: boolean } = {}) {
  const plataforma = await crearPlataforma();
  const reloj = { ahora: () => new Date(AHORA.getTime() + desplazamiento) };
  let desplazamiento = 0;
  const { conYoutube = false, ...opcionesSondeo } = opciones;
  const entornoReal = {
    ZERNIO_API_KEY: CLAVE_ZERNIO,
    ...(conYoutube ? SECRETOS : {}),
  };
  const publicadores = crearPublicadores({
    modo: "real",
    lector: crearLectorEntorno(entornoReal),
    reloj,
    destinos: plataforma.destinos,
  });
  const app = await montarPublicacion({ publicadores });
  const avisos: string[] = [];
  const sondeo = crearSondeoRemoto({
    almacen: app.almacen,
    publicadores,
    reloj,
    entorno: { ZERNIO_API_KEY: CLAVE_ZERNIO },
    avisar: (mensaje) => avisos.push(mensaje),
    ...opcionesSondeo,
  });
  return {
    ...app,
    plataforma,
    sondeo,
    avisos,
    publicadores,
    reloj,
    avanzarSondeo: (ms: number) => {
      desplazamiento += ms;
    },
    cerrar: () => plataforma.cerrar(),
  };
}

type Montaje = Awaited<ReturnType<typeof montar>>;

/** Programa una red (episodio 9) y atiende la cola. */
async function programar(app: Montaje, redes: Red[]) {
  const respuesta = await app.publicar(9, redes);
  expect(respuesta.statusCode).toBe(202);
  await app.atender();
}

const guardada = async (app: Montaje, red: Red) => (await app.guardado(9)).redes[red];
const consultas = (p: Plataforma) => p.de("zernio:estado").length;

describe("programar con Zernio", () => {
  it("Instagram y TikTok quedan `programado` con su id remoto y sin tocar otras plataformas", async () => {
    const app = await montar();
    await programar(app, ["instagram", "tiktok"]);
    for (const red of ["instagram", "tiktok"] as const) {
      const publicacion = await guardada(app, red);
      expect(publicacion.estado).toBe("programado");
      expect(publicacion.idRemoto).toBe("post-zernio-1");
    }
    expect(app.plataforma.de("zernio:crear")).toHaveLength(2);
    expect(app.plataforma.pasos().every((paso) => paso.startsWith("zernio:"))).toBe(true);
    await app.cerrar();
  });

  it("la vista ofrece «programar» con Instagram y el simulador acepta fecha futura sin inmediato", async () => {
    const app = await montar();
    const vista: EpisodioVista = await app.vista(9);
    expect(vista.redes.instagram.estado).toBe("aprobado");
    const simulacion = (
      await app.pedir("POST", `/api/episodios/${app.idDe(9)}/simular`, {
        cuerpo: { redes: ["instagram", "tiktok"] },
      })
    ).json();
    expect(simulacion.publicable).toBe(true);
    expect(simulacion.rechazos).toEqual([]);
    expect(simulacion.redes.instagram.programaEnPlataforma).toBe(true);
    expect(app.plataforma.peticiones).toEqual([]);
    await app.cerrar();
  });
});

describe("sondeo del estado remoto", () => {
  it("un programado pasa a publicado con su enlace y deja de sondearse", async () => {
    const app = await montar();
    await programar(app, ["instagram"]);
    app.plataforma.cuando("zernio:estado", {
      cuerpo: {
        id: "post-zernio-1",
        status: "published",
        platforms: [
          {
            platform: "instagram",
            status: "published",
            platformPostUrl: "https://instagram.com/reel/abc/",
          },
        ],
      },
    });
    app.avanzarSondeo(10 * MINUTO);
    expect(await app.sondeo.sondear()).toBe(1);
    const publicacion = await guardada(app, "instagram");
    expect(publicacion.estado).toBe("publicado");
    expect(publicacion.url).toBe("https://instagram.com/reel/abc/");
    expect(await app.eventos("estado-remoto")).toHaveLength(1);

    app.avanzarSondeo(60 * MINUTO);
    expect(await app.sondeo.sondear()).toBe(0);
    expect(consultas(app.plataforma)).toBe(1);
    await app.cerrar();
  });

  it("un post fallido pasa a error con el motivo", async () => {
    const app = await montar();
    await programar(app, ["tiktok"]);
    app.plataforma.cuando("zernio:estado", {
      cuerpo: {
        status: "failed",
        platforms: [{ platform: "tiktok", status: "failed", error: "TikTok rechazó el video" }],
      },
    });
    app.avanzarSondeo(10 * MINUTO);
    await app.sondeo.sondear();
    const publicacion = await guardada(app, "tiktok");
    expect(publicacion.estado).toBe("error");
    expect(publicacion.ultimoError).toContain("TikTok rechazó el video");
    expect((await app.vista(9)).redes.tiktok.estadoVisible).toBe("revisar");
    await app.cerrar();
  });

  it("mientras Zernio siga pendiente no cambia nada y reintenta tras el intervalo", async () => {
    const app = await montar();
    await programar(app, ["instagram"]);
    expect(await app.sondeo.sondear()).toBe(1);
    // Falta más de 3 h: cada 30 min, no antes.
    app.avanzarSondeo(INTERVALO_LEJOS_MS - MINUTO);
    expect(await app.sondeo.sondear()).toBe(0);
    app.avanzarSondeo(2 * MINUTO);
    expect(await app.sondeo.sondear()).toBe(1);
    expect((await guardada(app, "instagram")).estado).toBe("programado");
    await app.cerrar();
  });

  it("un fallo de red al consultar no cambia el estado y avisa sin la clave", async () => {
    const app = await montar();
    await programar(app, ["instagram"]);
    app.plataforma.cuando("zernio:estado", "5xx");
    await app.sondeo.sondear();
    expect((await guardada(app, "instagram")).estado).toBe("programado");
    expect(app.avisos).toHaveLength(1);
    expect(app.avisos.join(" ")).not.toContain(CLAVE_ZERNIO);
    await app.cerrar();
  });

  it("respeta el máximo de peticiones por minuto", async () => {
    const app = await montar({ maximoPorMinuto: 1 });
    await programar(app, ["instagram", "tiktok"]);
    expect(await app.sondeo.sondear()).toBe(1);
    app.avanzarSondeo(15_000);
    expect(await app.sondeo.sondear()).toBe(0);
    app.avanzarSondeo(MINUTO);
    expect(await app.sondeo.sondear()).toBe(1);
    await app.cerrar();
  });

  it("no consulta nada que no esté programado en Zernio", async () => {
    const app = await montar();
    expect(await app.sondeo.sondear()).toBe(0);
    expect(app.plataforma.peticiones).toEqual([]);
    await app.cerrar();
  });

  it("cuánto esperar depende de lo que falta para la fecha", () => {
    expect(intervaloDeSondeo(LEJOS_MS + 1)).toBe(INTERVALO_LEJOS_MS);
    expect(intervaloDeSondeo(LEJOS_MS)).toBe(INTERVALO_CERCA_MS);
    expect(intervaloDeSondeo(-1)).toBeLessThan(INTERVALO_CERCA_MS);
  });
});

describe("sondeo de YouTube «Por confirmar»", () => {
  const DIA = 24 * 60 * MINUTO;
  const estadoYoutube = (privacyStatus: string) => ({
    cuerpo: { items: [{ id: "yt-123", status: { uploadStatus: "processed", privacyStatus } }] },
  });

  // Otros episodios de la base de prueba también tienen YouTube programado: se mira solo `yt-123`.
  const deEste = (p: Plataforma) =>
    p.de("youtube:estado").filter((peticion) => peticion.ruta.includes("id=yt-123"));

  it("no consulta si faltan credenciales", async () => {
    const app = await montar();
    app.avanzarSondeo(10 * DIA);
    await app.sondeo.sondear();
    expect(app.plataforma.de("youtube:estado")).toHaveLength(0);
    expect(app.plataforma.de("youtube:token")).toHaveLength(0);
    await app.cerrar();
  });

  it("no consulta mientras la fecha programada es futura", async () => {
    const app = await montar({ conYoutube: true });
    await programar(app, ["youtube"]);
    expect((await guardada(app, "youtube")).estado).toBe("programado");
    app.avanzarSondeo(MINUTO);
    await app.sondeo.sondear();
    expect(deEste(app.plataforma)).toHaveLength(0);
    await app.cerrar();
  });

  it("un programado con fecha pasada y video público pasa a publicado y se mide", async () => {
    const app = await montar({ conYoutube: true });
    await programar(app, ["youtube"]);
    app.avanzarSondeo(10 * DIA);
    await app.sondeo.sondear();
    expect(deEste(app.plataforma)).toHaveLength(1);
    const publicacion = await guardada(app, "youtube");
    expect(publicacion.estado).toBe("publicado");
    expect(publicacion.url).toBe("https://www.youtube.com/shorts/yt-123");
    const eventos = await app.eventos("estado-remoto");
    expect(eventos.filter((e) => e.episodioId === app.idDe(9) && e.red === "youtube")).toHaveLength(
      1,
    );

    const recolector = crearRecolectorMetricas({
      modo: "real",
      almacen: app.almacen,
      publicadores: app.publicadores,
      reloj: app.reloj,
      entorno: {},
    });
    await recolector.actualizar({ red: "youtube" });
    const historial = await app.almacen.leer((tx) => tx.metricas.historial());
    expect(
      historial.some((fila) => fila.episodioId === app.idDe(9) && fila.red === "youtube"),
    ).toBe(true);
    await app.cerrar();
  });

  it("si el video sigue privado no cambia nada", async () => {
    const app = await montar({ conYoutube: true });
    await programar(app, ["youtube"]);
    app.plataforma.cuando("youtube:estado", estadoYoutube("private"));
    app.avanzarSondeo(10 * DIA);
    await app.sondeo.sondear();
    expect(deEste(app.plataforma)).toHaveLength(1);
    expect((await guardada(app, "youtube")).estado).toBe("programado");
    await app.cerrar();
  });

  it.each(["401", "403"] as const)("con %s lo deja programado sin marcar error", async (codigo) => {
    const app = await montar({ conYoutube: true });
    await programar(app, ["youtube"]);
    app.plataforma.cuando("youtube:estado", codigo === "401" ? "401" : { estado: 403 });
    app.avanzarSondeo(10 * DIA);
    await app.sondeo.sondear();
    const publicacion = await guardada(app, "youtube");
    expect(publicacion.estado).toBe("programado");
    expect(publicacion.ultimoError).toBeNull();
    expect(app.avisos).toHaveLength(0);
    await app.cerrar();
  });
});

describe("restablecer un programado", () => {
  it("borra el post en Zernio y deja la red lista para crearlo otra vez", async () => {
    const app = await montar();
    await programar(app, ["instagram"]);
    const respuesta = await app.pedir(
      "POST",
      `/api/episodios/${app.idDe(9)}/redes/instagram/restablecer`,
      {
        cuerpo: { confirmado: true },
      },
    );
    expect(respuesta.statusCode).toBe(200);
    expect(app.plataforma.de("zernio:borrar")).toHaveLength(1);
    expect(app.plataforma.de("zernio:borrar")[0]?.ruta).toBe("/v2/posts/post-zernio-1");
    const publicacion = await guardada(app, "instagram");
    expect(publicacion.estado).toBe("aprobado");
    expect(publicacion.idRemoto).toBeNull();
    expect(publicacion.ciclo).toBe(2);
    await app.cerrar();
  });

  it("si Zernio no borra el post, no se restablece", async () => {
    const app = await montar();
    await programar(app, ["tiktok"]);
    app.plataforma.cuando("zernio:borrar", "5xx");
    const respuesta = await app.pedir(
      "POST",
      `/api/episodios/${app.idDe(9)}/redes/tiktok/restablecer`,
      {
        cuerpo: { confirmado: true },
      },
    );
    expect(respuesta.statusCode).toBe(409);
    expect(respuesta.body).not.toContain(CLAVE_ZERNIO);
    expect((await guardada(app, "tiktok")).estado).toBe("programado");
    await app.cerrar();
  });
});

describe("reglas de elegibilidad", () => {
  const episodio = crearEpisodio({ fechaHora: "2030-01-19T15:00:00-06:00" });
  const peticion = { redes: ["instagram"] as Red[], inmediato: false, ahora: AHORA };

  it("sin Zernio, Instagram sigue sin programar", () => {
    expect(motivoDeElegibilidad(episodio, "instagram", peticion)).toBe(
      "Instagram no programa por API: solo admite «publicar ahora».",
    );
  });

  it("con Zernio, Instagram se programa con otras redes y exige fecha futura", () => {
    const con = { ...peticion, redes: ["instagram", "tiktok"] as Red[], programa: true };
    expect(motivoDeElegibilidad(episodio, "instagram", con)).toBeNull();
    const pasado = crearEpisodio({ fechaHora: "2030-01-10T10:00:00-06:00" });
    expect(motivoDeElegibilidad(pasado, "instagram", con)).toMatch(/10 minutos/);
  });

  it("en simulador y desactivada con clave no se toca la red", async () => {
    for (const modo of ["simulador", "desactivada"]) {
      const plataforma = await crearPlataforma();
      const app = await montarPublicacion({
        env: { VP_PUBLICACION: modo, ZERNIO_API_KEY: CLAVE_ZERNIO },
        publicadores: { destinos: plataforma.destinos },
      });
      await app.pedir("POST", `/api/episodios/${app.idDe(9)}/simular`, {
        cuerpo: { redes: ["instagram", "tiktok"] },
      });
      await app.publicar(9, ["instagram", "tiktok"]);
      await app.atender();
      expect(plataforma.peticiones).toEqual([]);
      await plataforma.cerrar();
    }
  });
});

describe("el trabajador", () => {
  it("sondea cuando no hay subidas pendientes y deja de hacerlo al detenerse", async () => {
    let llamadas = 0;
    const app = await montarPublicacion({
      trabajador: {
        pausaMs: 5,
        sondeo: {
          sondear: async () => {
            llamadas += 1;
            return 0;
          },
        },
      },
    });
    app.trabajador.iniciar();
    while (llamadas < 2) await new Promise((resolver) => setTimeout(resolver, 5));
    await app.trabajador.detener(100);
    const total = llamadas;
    await new Promise((resolver) => setTimeout(resolver, 30));
    expect(llamadas).toBe(total);
  });
});
