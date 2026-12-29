import { describe, expect, it } from "vitest";
import { REDES } from "../../src/compartido/redes.ts";
import type { Episodio } from "../../src/compartido/tipos.ts";
import {
  type CodigoAlerta,
  calcularResumen,
  type EntradaEpisodio,
  type EntradaResumen,
} from "../../src/server/dominio/resumen.ts";
import {
  AHORA,
  type CambiosEpisodio,
  conAprobacion,
  crearEpisodio,
  fechaRelativa,
} from "../apoyo/fabricas.ts";

const HUELLA = "f".repeat(64);

function entrada(episodio: Episodio, extra: Partial<EntradaEpisodio> = {}): EntradaEpisodio {
  return {
    episodio,
    huellaActual: HUELLA,
    trabajos: [],
    medios: { video: true, portada: true },
    versionNueva: null,
    ...extra,
  };
}

const de = (cambios: CambiosEpisodio, extra: Partial<EntradaEpisodio> = {}) =>
  entrada(crearEpisodio(cambios), extra);

/** Sin «hueco_calendario»: es una regla aparte (probada en `alertas-reglas.test.ts`) que añade ruido aquí. */
const resumir = (episodios: EntradaEpisodio[], extra: Partial<EntradaResumen> = {}) => {
  const resumen = calcularResumen({ episodios, ...extra }, AHORA);
  return {
    ...resumen,
    alertas: resumen.alertas.filter((a) => a.codigo !== "hueco_calendario"),
  };
};

/** Alertas de YouTube o de episodio, para no repetir cada una por cuatro redes. */
const codigos = (episodios: EntradaEpisodio[]) =>
  resumir(episodios)
    .alertas.filter((a) => a.red === undefined || a.red === "youtube")
    .map((a) => a.codigo);

describe("tamaños de la cola", () => {
  it.each([0, 1, 18, 50])("%i episodios", (n) => {
    const episodios = Array.from({ length: n }, (_, i) =>
      de({ numero: i + 1, fechaHora: fechaRelativa(i + 1), todas: { estado: "programado" } }),
    );
    const { kpis, huecos, alertas } = resumir(episodios);
    for (const red of REDES) {
      expect(kpis[red]).toEqual({
        publicados: 0,
        programados: n,
        porConfirmar: 0,
        aprobados: 0,
        borradores: 0,
        problemas: 0,
        total: n,
        proxima: n > 0 ? fechaRelativa(1) : null,
        diasCubiertos: n,
      });
    }
    // El único hueco posible es hoy.
    expect(huecos).toHaveLength(n > 0 ? 4 : 0);
    expect(alertas).toEqual([]);
  });
});

describe("detalle de las alertas", () => {
  it("termina en un solo punto aunque la hora ya traiga el suyo", () => {
    const { alertas } = resumir([de({ numero: 1, fechaHora: fechaRelativa(1) })]);
    expect(alertas.length).toBeGreaterThan(0);
    for (const { detalle } of alertas) {
      expect(detalle).toMatch(/[^.]\.$/);
    }
  });
});

describe("KPI", () => {
  it("clasifica cada publicación en una sola casilla", () => {
    const { kpis } = resumir([
      de({ numero: 1, fechaHora: fechaRelativa(-3), todas: { estado: "publicado" } }),
      de({ numero: 2, fechaHora: fechaRelativa(-2), todas: { estado: "programado" } }),
      de({ numero: 3, fechaHora: fechaRelativa(2), todas: { estado: "programado" } }),
      de({ numero: 4, fechaHora: fechaRelativa(3), todas: { estado: "aprobado" } }),
      de({ numero: 5, fechaHora: fechaRelativa(4) }),
      de({ numero: 6, fechaHora: fechaRelativa(-1) }),
      de({ numero: 7, fechaHora: fechaRelativa(5), todas: { estado: "error" } }),
    ]);
    expect(kpis.facebook).toEqual({
      publicados: 1,
      programados: 1,
      porConfirmar: 1,
      aprobados: 1,
      borradores: 1,
      problemas: 2,
      total: 7,
      proxima: fechaRelativa(2),
      diasCubiertos: 0,
    });
  });

  it("los días cubiertos empiezan mañana y se cortan en el primer día sin nada", () => {
    const { kpis } = resumir([
      de({ numero: 1, fechaHora: fechaRelativa(0, "23:00"), todas: { estado: "programado" } }),
      de({ numero: 2, fechaHora: fechaRelativa(1), todas: { estado: "programado" } }),
      de({ numero: 3, fechaHora: fechaRelativa(2), todas: { estado: "publicado" } }),
      de({ numero: 4, fechaHora: fechaRelativa(3), todas: { estado: "aprobado" } }),
      de({ numero: 5, fechaHora: fechaRelativa(4), todas: { estado: "programado" } }),
    ]);
    expect(kpis.youtube.diasCubiertos).toBe(2);
  });
});

describe("huecos", () => {
  it("lista por red los días sin publicación entre hoy y la última fecha", () => {
    const { huecos } = resumir([
      de({ numero: 1, fechaHora: fechaRelativa(0) }),
      de({
        numero: 2,
        fechaHora: fechaRelativa(3, "23:30"),
        redes: { tiktok: { fechaHora: fechaRelativa(1) } },
      }),
    ]);
    const dias = (red: string) => huecos.filter((h) => h.red === red).map((h) => h.dia);
    expect(dias("youtube")).toEqual(["2030-01-11", "2030-01-12"]);
    expect(dias("tiktok")).toEqual(["2030-01-12", "2030-01-13"]);
  });

  it("no hay huecos si todo es pasado", () => {
    expect(resumir([de({ fechaHora: fechaRelativa(-5) })]).huecos).toEqual([]);
  });
});

describe("alertas", () => {
  const aprobado = (cambios: CambiosEpisodio = {}) => ({
    aprobacion: conAprobacion(HUELLA),
    todas: { estado: "aprobado" as const },
    ...cambios,
  });

  it.each<[CodigoAlerta, EntradaEpisodio]>([
    ["incierto", de({ todas: { estado: "error" } })],
    ["incierto", de(aprobado(), { trabajos: [{ red: "youtube", estado: "incierto" }] })],
    ["fallo", de(aprobado({ todas: { estado: "aprobado", ultimoError: "x" } }))],
    ["vencido", de({ fechaHora: fechaRelativa(-1) })],
    ["por_confirmar", de({ fechaHora: fechaRelativa(-1), todas: { estado: "programado" } })],
    ["proximo_sin_programar", de({ fechaHora: fechaRelativa(2, "12:00") })],
    ["aprobacion_invalida", de(aprobado(), { huellaActual: "0".repeat(64) })],
    ["medio_faltante", de({}, { medios: { video: false, portada: true } })],
    ["medio_faltante", de({}, { medios: { video: true, portada: false } })],
    ["version_nueva_video", de({}, { versionNueva: 2 })],
  ])("%s", (esperado, episodio) => {
    expect(codigos([episodio])).toEqual([esperado]);
  });

  it("conflicto_v1", () => {
    const { alertas } = resumir([de({})], {
      conflictosV1: [{ episodioId: "ep01-prueba", red: "tiktok" }],
    });
    expect(alertas).toMatchObject([
      {
        codigo: "conflicto_v1",
        clave: `conflicto_v1:ep01-prueba:tiktok:${fechaRelativa(5)}`,
        gravedad: "atencion",
      },
    ]);
  });

  it("«próximo» llega exactamente hasta 48 horas", () => {
    expect(codigos([de({ fechaHora: fechaRelativa(2, "12:00") })])).toHaveLength(1);
    expect(codigos([de({ fechaHora: fechaRelativa(2, "12:01") })])).toEqual([]);
  });

  it("no avisa de lo ya publicado ni de versiones de episodios en plataforma", () => {
    const publicado = de(aprobado({ todas: { estado: "publicado" } }), {
      huellaActual: "0".repeat(64),
      medios: { video: false, portada: false },
      versionNueva: 3,
    });
    expect(codigos([publicado])).toEqual([]);
    expect(codigos([de({ todas: { estado: "programado" } }, { versionNueva: 3 })])).toEqual([]);
  });

  it("clave estable codigo:episodio:red:fecha", () => {
    const [alerta] = resumir([de({ fechaHora: fechaRelativa(-1) })]).alertas;
    expect(alerta?.clave).toBe(`vencido:ep01-prueba:facebook:${fechaRelativa(-1)}`);
  });

  it("las descartadas desaparecen salvo las críticas, que van primero", () => {
    const episodios = [
      de({ numero: 1, fechaHora: fechaRelativa(-1) }),
      de({ numero: 2, todas: { estado: "error" } }),
    ];
    const todas = resumir(episodios).alertas;
    expect(todas.map((a) => a.gravedad)).toEqual([
      ...Array(4).fill("critica"),
      ...Array(4).fill("atencion"),
    ]);
    const descartadas = new Set(todas.map((a) => a.clave));
    const quedan = resumir(episodios, { descartadas }).alertas;
    expect(quedan.map((a) => a.codigo)).toEqual(Array(4).fill("incierto"));
  });
});
