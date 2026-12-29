/** Reglas nuevas de alertas (paso 6): cada una con su caso positivo y sus falsos positivos. */
import { describe, expect, it } from "vitest";
import type { Red } from "../../src/compartido/redes.ts";
import {
  alertasDeCaidaVistas,
  calcularResumen,
  type EntradaEpisodio,
  type EntradaResumen,
  type LecturaVistas,
} from "../../src/server/dominio/resumen.ts";
import {
  AHORA,
  type CambiosEpisodio,
  conAprobacion,
  crearEpisodio,
  fechaRelativa,
} from "../apoyo/fabricas.ts";

const HUELLA = "f".repeat(64);

const de = (cambios: CambiosEpisodio): EntradaEpisodio => ({
  episodio: crearEpisodio(cambios),
  huellaActual: HUELLA,
  trabajos: [],
  medios: { video: true, portada: true },
  versionNueva: null,
});

const resumir = (episodios: EntradaEpisodio[], extra: Partial<EntradaResumen> = {}) =>
  calcularResumen({ episodios, ...extra }, AHORA);

const porCodigo = (resumen: ReturnType<typeof resumir>, codigo: string) =>
  resumen.alertas.filter((a) => a.codigo === codigo);

describe("publicación fallida o incierta (se conservan)", () => {
  it("un error en YouTube o un aprobado con error pasan a críticas", () => {
    const resumen = resumir([
      de({ numero: 1, redes: { youtube: { estado: "error", ultimoError: "Falló la subida." } } }),
      de({
        numero: 2,
        aprobacion: conAprobacion(HUELLA),
        redes: { facebook: { estado: "aprobado", ultimoError: "Rechazado." } },
      }),
    ]);
    expect(porCodigo(resumen, "incierto")[0]?.gravedad).toBe("critica");
    expect(porCodigo(resumen, "fallo")[0]?.gravedad).toBe("critica");
  });
});

describe("remoto_fallo: el post de Zernio falló o desapareció", () => {
  const con = (red: Red, ultimoError: string, idRemoto: string | null = "post-1") =>
    resumir([
      de({
        numero: 1,
        fechaHora: fechaRelativa(2),
        redes: { [red]: { estado: "error", idRemoto, ultimoError } },
      }),
    ]);

  it("Instagram con post remoto y error de Zernio", () => {
    const resumen = con("instagram", "El post ya no existe en Zernio.");
    expect(porCodigo(resumen, "remoto_fallo")).toHaveLength(1);
    expect(porCodigo(resumen, "remoto_fallo")[0]?.gravedad).toBe("critica");
    expect(porCodigo(resumen, "incierto").filter((a) => a.red === "instagram")).toHaveLength(0);
    expect(porCodigo(resumen, "remoto_fallo")[0]?.detalle).toContain("ya no existe en Zernio");
  });

  it("sin post remoto o en otra red sigue siendo «fallo»", () => {
    expect(
      porCodigo(con("instagram", "Zernio no pudo publicar", null), "remoto_fallo"),
    ).toHaveLength(0);
    expect(porCodigo(con("youtube", "Zernio no pudo publicar"), "remoto_fallo")).toHaveLength(0);
    expect(porCodigo(con("tiktok", "Otro error cualquiera"), "remoto_fallo")).toHaveLength(0);
  });
});

describe("hueco_calendario", () => {
  it("una sola alerta con el primer día vacío (sin contar hoy), sus redes y cuántos huecos siguen", () => {
    const resumen = resumir([
      de({ numero: 1, fechaHora: fechaRelativa(1), todas: { estado: "programado" } }),
      de({
        numero: 2,
        fechaHora: fechaRelativa(4),
        todas: { estado: "programado" },
        redes: { youtube: { estado: "borrador" } },
      }),
    ]);
    const huecos = porCodigo(resumen, "hueco_calendario");
    expect(huecos).toHaveLength(1);
    expect(huecos[0]).toMatchObject({ gravedad: "atencion", titulo: "Días sin nada programado" });
    // Día 2 y 3 vacíos en las cuatro redes; el día 4 tiene algo (en cualquier estado) en cada red.
    expect(huecos[0]?.detalle).toBe(
      "El 2030-01-12 no hay nada programado en YouTube, TikTok, Instagram, Facebook (y 4 hueco(s) más en los días siguientes).",
    );
    expect(huecos[0]?.clave).toBe("hueco_calendario:::2030-01-12");
  });

  it("sin huecos, sin alerta", () => {
    const resumen = resumir([
      de({ numero: 1, fechaHora: fechaRelativa(1), todas: { estado: "programado" } }),
      de({ numero: 2, fechaHora: fechaRelativa(2), todas: { estado: "programado" } }),
    ]);
    expect(porCodigo(resumen, "hueco_calendario")).toHaveLength(0);
  });
});

describe("credencial", () => {
  it("faltante, vencida y reconexión son críticas; sin permiso de métricas es de atención", () => {
    const resumen = resumir([], {
      credenciales: [
        { red: "youtube", tipo: "faltante", detalle: "Faltan variables." },
        { red: "facebook", tipo: "vencido", detalle: "Venció." },
        { red: "instagram", tipo: "reconectar", detalle: "Reconecta." },
        { red: "tiktok", tipo: "sin_permiso", detalle: "Sin permiso." },
      ],
    });
    const credenciales = porCodigo(resumen, "credencial");
    // El resumen ordena por gravedad y luego por clave.
    expect(credenciales.map((a) => [a.red, a.gravedad])).toEqual([
      ["facebook", "critica"],
      ["instagram", "critica"],
      ["youtube", "critica"],
      ["tiktok", "atencion"],
    ]);
    expect(credenciales[2]?.titulo).toBe("Falta una credencial: YouTube");
  });
});

describe("listo_sin_programar", () => {
  const aprobado = (dias: number) =>
    de({
      numero: 1,
      fechaHora: fechaRelativa(dias),
      aprobacion: conAprobacion(HUELLA),
      todas: { estado: "aprobado" },
    });

  it("aprobado que sale en 4 días avisa; más lejos, no", () => {
    expect(porCodigo(resumir([aprobado(4)]), "listo_sin_programar")).not.toHaveLength(0);
    expect(porCodigo(resumir([aprobado(8)]), "listo_sin_programar")).toHaveLength(0);
  });

  it("menos de 48 h lo cubre «proximo_sin_programar», sin duplicar", () => {
    const resumen = resumir([aprobado(1)]);
    expect(porCodigo(resumen, "listo_sin_programar")).toHaveLength(0);
    expect(porCodigo(resumen, "proximo_sin_programar")).not.toHaveLength(0);
  });

  it("el umbral es configurable y un borrador no cuenta", () => {
    expect(
      porCodigo(resumir([aprobado(4)], { diasListoSinProgramar: 2 }), "listo_sin_programar"),
    ).toHaveLength(0);
    const borrador = de({ numero: 1, fechaHora: fechaRelativa(4), todas: { estado: "borrador" } });
    expect(porCodigo(resumir([borrador]), "listo_sin_programar")).toHaveLength(0);
  });
});

describe("caida_vistas", () => {
  const lectura = (n: number, vistas: number, dias = 20 - n): LecturaVistas => ({
    episodioId: `ep${n}`,
    red: "youtube",
    fecha: fechaRelativa(-dias),
    vistas,
  });
  const previas = [1, 2, 3, 4, 5].map((n) => lectura(n, 1000));

  it("la última madura con menos del 30 % del promedio avisa", () => {
    const alertas = alertasDeCaidaVistas([...previas, lectura(6, 200, 5)], AHORA);
    expect(alertas).toHaveLength(1);
    expect(alertas[0]).toMatchObject({ codigo: "caida_vistas", red: "youtube", episodioId: "ep6" });
  });

  it("una caída moderada no avisa", () => {
    expect(alertasDeCaidaVistas([...previas, lectura(6, 500, 5)], AHORA)).toEqual([]);
  });

  it("con pocos datos no avisa (menos de 5 previas)", () => {
    expect(alertasDeCaidaVistas([...previas.slice(1), lectura(6, 1, 5)], AHORA)).toEqual([]);
  });

  it("con promedios minúsculos no avisa (ruido)", () => {
    const poco = [1, 2, 3, 4, 5].map((n) => lectura(n, 20));
    expect(alertasDeCaidaVistas([...poco, lectura(6, 0, 5)], AHORA)).toEqual([]);
  });

  it("una publicación reciente (aún sin madurar) no se mide", () => {
    expect(alertasDeCaidaVistas([...previas, lectura(6, 0, 1)], AHORA)).toEqual([]);
  });
});

describe("comentarios_pendientes", () => {
  const pendiente = (horas: number) => ({
    episodioId: "ep01-prueba",
    red: "instagram" as const,
    cantidad: 2,
    masAntiguo: new Date(AHORA.getTime() - horas * 3_600_000).toISOString(),
  });

  it("avisa pasadas 24 h por defecto y no antes", () => {
    expect(
      porCodigo(resumir([], { comentarios: [pendiente(25)] }), "comentarios_pendientes"),
    ).toHaveLength(1);
    expect(
      porCodigo(resumir([], { comentarios: [pendiente(23)] }), "comentarios_pendientes"),
    ).toHaveLength(0);
  });

  it("el plazo es configurable", () => {
    const resumen = resumir([], { comentarios: [pendiente(5)], horasComentario: 4 });
    expect(porCodigo(resumen, "comentarios_pendientes")[0]?.detalle).toMatch(
      /2 comentario\(s\).*4 h/,
    );
  });
});
