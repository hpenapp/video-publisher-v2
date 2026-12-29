/** Reglas puras de métricas: panel por rango, mejores horas y datos insuficientes. */
import { describe, expect, it } from "vitest";
import {
  agruparFranjas,
  diaYHoraLocal,
  etiquetaFranja,
  franjaUtcALocal,
  type LecturaMetricas,
  type Metricas,
  metricasVacias,
  sumarMetricas,
} from "../../src/compartido/metricas.ts";
import type { Red } from "../../src/compartido/redes.ts";
import {
  calcularMejoresHoras,
  calcularPanel,
  INTERVALO_SIN_PERMISO_MS,
  intervaloDeMetricas,
  proximaLectura,
} from "../../src/server/casos/metricas.ts";
import { AHORA, crearEpisodio, fechaRelativa } from "../apoyo/fabricas.ts";

const HORA = 3_600_000;
const DIA = 24 * HORA;

const metricas = (cambios: Partial<Metricas> = {}): Metricas => ({
  ...metricasVacias(),
  ...cambios,
});
const lectura = (
  episodioId: string,
  red: Red,
  leidoEn: string,
  cambios: Partial<Metricas>,
): LecturaMetricas => ({ episodioId, red, leidoEn, metricas: metricas(cambios) });

const publicado = (numero: number, red: Red, fechaHora: string) =>
  crearEpisodio({
    numero,
    fechaHora,
    redes: { [red]: { estado: "publicado", idRemoto: `r${numero}` } },
  });

describe("espaciado de lecturas", () => {
  it("cada hora el primer día, cada 6 h la primera semana y cada 24 h después", () => {
    expect(intervaloDeMetricas(2 * HORA)).toBe(HORA);
    expect(intervaloDeMetricas(DIA + HORA)).toBe(6 * HORA);
    expect(intervaloDeMetricas(8 * DIA)).toBe(DIA);
  });

  it("sin intento previo toca ya; después, según la antigüedad; sin permiso, una vez al día", () => {
    expect(proximaLectura(undefined, 0)).toBe(Number.NEGATIVE_INFINITY);
    const base = { episodioId: "e", red: "instagram" as const, mensaje: null };
    const intento = AHORA.toISOString();
    expect(proximaLectura({ ...base, estado: "ok", intentadoEn: intento }, 2 * HORA)).toBe(
      AHORA.getTime() + HORA,
    );
    expect(proximaLectura({ ...base, estado: "ok", intentadoEn: intento }, 3 * DIA)).toBe(
      AHORA.getTime() + 6 * HORA,
    );
    expect(proximaLectura({ ...base, estado: "sin_permiso", intentadoEn: intento }, 2 * HORA)).toBe(
      AHORA.getTime() + INTERVALO_SIN_PERMISO_MS,
    );
  });
});

describe("zona horaria", () => {
  it("pasa una franja UTC a CDMX (UTC−6, sin horario de verano)", () => {
    // Lunes 01:00 UTC es domingo 19:00 en CDMX.
    expect(franjaUtcALocal(0, 1)).toEqual({ dia: 6, hora: 19 });
    expect(franjaUtcALocal(2, 14)).toEqual({ dia: 2, hora: 8 });
    expect(diaYHoraLocal(new Date("2030-01-10T18:00:00Z"))).toEqual({ dia: 3, hora: 12 });
    expect(etiquetaFranja({ dia: 1, hora: 19 })).toBe("martes 19:00");
  });

  it("une las franjas que caen en la misma hora local con promedio ponderado", () => {
    expect(
      agruparFranjas([
        { dia: 1, hora: 5, promedio: 10, publicaciones: 1 },
        { dia: 1, hora: 5, promedio: 40, publicaciones: 3 },
      ]),
    ).toEqual([{ dia: 1, hora: 5, promedio: 32.5, publicaciones: 4 }]);
  });
});

describe("panel de Analytics", () => {
  const ep1 = publicado(1, "instagram", fechaRelativa(-20));
  const ep2 = publicado(2, "instagram", fechaRelativa(-3));
  const historial = [
    lectura(ep1.id, "instagram", "2030-01-01T12:00:00Z", { vistas: 100, meGusta: 10 }),
    lectura(ep1.id, "instagram", "2030-01-09T12:00:00Z", { vistas: 160, meGusta: 16 }),
    lectura(ep2.id, "instagram", "2030-01-08T12:00:00Z", { vistas: 50, meGusta: 5 }),
    lectura(ep2.id, "instagram", "2030-01-10T12:00:00Z", { vistas: 80, meGusta: 9 }),
  ];
  const entrada = { episodios: [ep1, ep2], historial, estados: [], ahora: AHORA };

  it("total acumulado, ganancia dentro del rango y tendencia diaria", () => {
    const panel = calcularPanel({ ...entrada, dias: 7 });
    const ig = panel.redes.find((r) => r.red === "instagram");
    expect(ig).toMatchObject({ publicadas: 2, medidas: 2, estado: "ok" });
    expect(ig?.total.vistas).toBe(240);
    // En 7 días: el ep1 ya valía 100 al inicio (+60) y el ep2 no existía (+80).
    expect(ig?.ganancia.vistas).toBe(140);
    expect(ig?.serie).toHaveLength(7);
    expect(ig?.serie.at(-1)).toMatchObject({ dia: "2030-01-10", vistas: 240 });
    expect(ig?.serie[0]).toMatchObject({ dia: "2030-01-04", vistas: 100 });
    // Con 90 días todo lo acumulado es ganancia.
    expect(calcularPanel({ ...entrada, dias: 90 }).redes[2]?.ganancia.vistas).toBe(240);
  });

  it("una primera lectura tardía de algo antiguo no cuenta como ganancia del rango", () => {
    // ep1 publicado hace 20 días, leído por primera vez hace 1 día con 5000 vistas de toda su vida.
    const antiguo = publicado(5, "instagram", fechaRelativa(-20));
    const tardia = [
      lectura(antiguo.id, "instagram", "2030-01-09T12:00:00Z", { vistas: 5000 }),
      lectura(antiguo.id, "instagram", "2030-01-10T12:00:00Z", { vistas: 5100 }),
    ];
    const panel = calcularPanel({
      episodios: [antiguo],
      historial: tardia,
      estados: [],
      ahora: AHORA,
      dias: 7,
    });
    const ig = panel.redes.find((r) => r.red === "instagram");
    expect(ig?.total.vistas).toBe(5100);
    expect(ig?.excluidas).toBe(1);
    expect(ig?.ganancia.vistas).toBeNull();
    // La serie no salta de 0 al total.
    expect(ig?.serie.every((p) => p.vistas === 0)).toBe(true);
    // Con 7 días y algo publicado dentro del rango sí cuenta desde cero.
    const nuevo = publicado(6, "instagram", fechaRelativa(-2));
    const dentro = calcularPanel({
      episodios: [nuevo],
      historial: [lectura(nuevo.id, "instagram", "2030-01-09T12:00:00Z", { vistas: 300 })],
      estados: [],
      ahora: AHORA,
      dias: 7,
    });
    expect(dentro.redes.find((r) => r.red === "instagram")).toMatchObject({ excluidas: 0 });
    expect(dentro.redes.find((r) => r.red === "instagram")?.ganancia.vistas).toBe(300);
  });

  it("tabla por episodio con su mejor red solo si hay dos redes medidas", () => {
    const doble = crearEpisodio({
      numero: 3,
      fechaHora: fechaRelativa(-2),
      redes: {
        instagram: { estado: "publicado", idRemoto: "a" },
        facebook: { estado: "publicado", idRemoto: "b" },
      },
    });
    const panel = calcularPanel({
      ...entrada,
      episodios: [ep1, doble],
      historial: [
        ...historial,
        lectura(doble.id, "instagram", "2030-01-10T10:00:00Z", { vistas: 10 }),
        lectura(doble.id, "facebook", "2030-01-10T10:00:00Z", { vistas: 70 }),
      ],
      dias: 30,
    });
    const fila = panel.episodios.find((e) => e.episodioId === doble.id);
    expect(fila?.mejorRed).toBe("facebook");
    expect(panel.episodios.find((e) => e.episodioId === ep1.id)?.mejorRed).toBeNull();
    // Más reciente primero.
    expect(panel.episodios.map((e) => e.numero)).toEqual([3, 1]);
  });

  it("distingue «sin datos todavía» de «sin permiso»", () => {
    const panel = calcularPanel({
      episodios: [ep1, publicado(4, "youtube", fechaRelativa(-1))],
      historial: [],
      estados: [
        {
          episodioId: "ep04-prueba",
          red: "youtube",
          estado: "sin_permiso",
          mensaje: "Sin permiso de lectura.",
          intentadoEn: AHORA.toISOString(),
        },
      ],
      ahora: AHORA,
      dias: 30,
    });
    expect(panel.redes.find((r) => r.red === "instagram")?.estado).toBe("sin_datos");
    expect(panel.redes.find((r) => r.red === "youtube")).toMatchObject({
      estado: "sin_permiso",
      mensaje: "Sin permiso de lectura.",
    });
    expect(panel.redes.find((r) => r.red === "tiktok")?.publicadas).toBe(0);
  });

  it("suma ignorando los null", () => {
    expect(sumarMetricas([metricas({ vistas: 1 }), metricas({ vistas: 2, meGusta: 3 })])).toEqual(
      metricas({ vistas: 3, meGusta: 3 }),
    );
  });
});

describe("mejores horas", () => {
  /** `n` episodios de Instagram publicados; los primeros `mejores` el martes 19:00 con más interacciones. */
  function serie(n: number, mejores: number) {
    const episodios = Array.from({ length: n }, (_, i) =>
      // 2030-01-08 es martes; 2030-01-09, miércoles.
      publicado(
        i + 1,
        "instagram",
        i < mejores ? `2030-01-08T19:00:00-06:00` : `2030-01-09T10:00:00-06:00`,
      ),
    );
    const historial = episodios.map((e, i) =>
      lectura(e.id, "instagram", "2030-01-10T10:00:00Z", { meGusta: i < mejores ? 100 : 10 }),
    );
    return { episodios, historial };
  }

  it("con menos de 10 publicaciones medidas devuelve «datos insuficientes» y no recomienda", () => {
    const ig = calcularMejoresHoras(serie(9, 5)).find((r) => r.red === "instagram");
    expect(ig).toMatchObject({ estado: "insuficiente", medidas: 9, minimo: 10, propias: [] });
    expect(ig?.zernio).toBeNull();
    // Publicadas pero sin lecturas tampoco cuentan.
    const sinLecturas = calcularMejoresHoras({ episodios: serie(12, 5).episodios, historial: [] });
    expect(sinLecturas.find((r) => r.red === "instagram")?.estado).toBe("insuficiente");
  });

  it("con 10 o más agrega por día y hora locales y ordena por interacciones promedio", () => {
    const ig = calcularMejoresHoras(serie(12, 6)).find((r) => r.red === "instagram");
    expect(ig?.estado).toBe("suficiente");
    expect(ig?.propias[0]).toEqual({ dia: 1, hora: 19, promedio: 100, publicaciones: 6 });
    expect(ig?.propias[1]).toEqual({ dia: 2, hora: 10, promedio: 10, publicaciones: 6 });
  });

  it("contrasta con Zernio (UTC → CDMX) y avisa si coinciden", () => {
    // Martes 19:00 en CDMX = miércoles 01:00 UTC = día 2, hora 1.
    const datos = serie(10, 5);
    const ig = calcularMejoresHoras({
      ...datos,
      zernio: { instagram: [{ dia: 2, hora: 1, promedio: 50, publicaciones: 4 }] },
    }).find((r) => r.red === "instagram");
    expect(ig?.zernio).toEqual([{ dia: 1, hora: 19, promedio: 50, publicaciones: 4 }]);
    expect(ig?.coinciden).toBe(true);
    const otra = calcularMejoresHoras({
      ...datos,
      zernio: { instagram: [{ dia: 4, hora: 15, promedio: 5, publicaciones: 1 }] },
    }).find((r) => r.red === "instagram");
    expect(otra?.coinciden).toBe(false);
  });
});
