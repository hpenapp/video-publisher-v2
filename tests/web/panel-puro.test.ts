import { describe, expect, it } from "vitest";
import type { Hueco, Resumen } from "../../src/server/dominio/resumen.ts";
import {
  chipsPorDia,
  diaDeSemana,
  esMes,
  etiquetaDia,
  horaCdmx,
  mesActual,
  nombreMes,
  semanasDelMes,
  sumarMeses,
} from "../../src/web/panel/calendario.ts";
import {
  aParams,
  FILTROS_VACIOS,
  filasDeMatriz,
  filtrarEpisodios,
  fraseDeSituacion,
  hayFiltros,
  leerFiltros,
  ordenCronologico,
  tramosDeHuecos,
} from "../../src/web/panel/filtros.ts";
import { crearEpisodio, fechaRelativa } from "../apoyo/fabricas.ts";
import { resumenDe, vistaDe } from "./apoyo.tsx";

describe("filtros ↔ URL", () => {
  it("lee y escribe vista, red, estado, texto y mes", () => {
    const filtros = leerFiltros(
      new URLSearchParams("vista=calendario&red=tiktok&estado=por_confirmar&q=ep09&mes=2030-02"),
    );
    expect(filtros).toEqual({
      vista: "calendario",
      red: "tiktok",
      estado: "por_confirmar",
      q: "ep09",
      mes: "2030-02",
    });
    expect(aParams(filtros).toString()).toBe(
      "vista=calendario&red=tiktok&estado=por_confirmar&q=ep09&mes=2030-02",
    );
  });

  it("la URL solo lleva lo que difiere del valor por defecto", () => {
    expect(aParams(FILTROS_VACIOS).toString()).toBe("");
    expect(aParams({ ...FILTROS_VACIOS, red: "youtube" }).toString()).toBe("red=youtube");
    expect(aParams({ ...FILTROS_VACIOS, q: "   " }).toString()).toBe("");
  });

  it("los valores inválidos se ignoran sin romper nada", () => {
    const filtros = leerFiltros(
      new URLSearchParams(
        `vista=otra&red=twitter&estado=inventado&mes=2030-13&q=${"x".repeat(200)}`,
      ),
    );
    expect(filtros.vista).toBe("matriz");
    expect(filtros.red).toBeNull();
    expect(filtros.estado).toBeNull();
    expect(filtros.mes).toBeNull();
    expect(filtros.q).toHaveLength(80);
  });

  it("hayFiltros ignora la vista y el mes", () => {
    expect(hayFiltros({ ...FILTROS_VACIOS, vista: "calendario", mes: "2030-01" })).toBe(false);
    expect(hayFiltros({ ...FILTROS_VACIOS, estado: "borrador" })).toBe(true);
  });
});

describe("filtrarEpisodios", () => {
  const a = vistaDe(crearEpisodio({ numero: 1, redes: { youtube: { estado: "borrador" } } }));
  const b = vistaDe(
    crearEpisodio({
      numero: 2,
      todas: { estado: "programado", idRemoto: "x" },
      redes: { tiktok: { estado: "borrador", idRemoto: null } },
    }),
  );
  const lista = [a, b];

  it("por texto en el id, sin distinguir mayúsculas", () => {
    expect(filtrarEpisodios(lista, { ...FILTROS_VACIOS, q: "EP02" }).map((e) => e.numero)).toEqual([
      2,
    ]);
  });

  it("por estado visible: sin red mira cualquiera; con red, solo esa", () => {
    const programado = { ...FILTROS_VACIOS, estado: "programado" } as const;
    expect(filtrarEpisodios(lista, programado).map((e) => e.numero)).toEqual([2]);
    expect(filtrarEpisodios(lista, { ...programado, red: "tiktok" })).toEqual([]);
    expect(filtrarEpisodios(lista, { ...programado, red: "youtube" }).map((e) => e.numero)).toEqual(
      [2],
    );
  });
});

describe("filasDeMatriz", () => {
  const dia = (n: number) => fechaRelativa(n).slice(0, 10);
  const episodios = [3, 1, 6].map((n) =>
    vistaDe(crearEpisodio({ numero: n, fechaHora: fechaRelativa(n) })),
  );

  it("ordena cronológicamente e intercala los huecos por día", () => {
    const huecos: Hueco[] = [
      { red: "youtube", dia: dia(2) },
      { red: "tiktok", dia: dia(2) },
      { red: "youtube", dia: dia(4) },
      { red: "instagram", dia: dia(9) },
    ];
    const filas = filasDeMatriz(episodios, huecos, ["youtube", "tiktok"], true);
    expect(
      filas.map((f) =>
        f.tipo === "episodio" ? `ep${f.episodio.numero}` : `hueco ${f.dia} ${f.redes}`,
      ),
    ).toEqual(["ep1", `hueco ${dia(2)} youtube,tiktok`, "ep3", `hueco ${dia(4)} youtube`, "ep6"]);
  });

  it("los días seguidos con las mismas redes forman un solo tramo; si cambian las redes o hay un día de por medio, otro", () => {
    const huecos: Hueco[] = [
      ...["2030-01-10", "2030-01-11", "2030-01-12"].flatMap((d) => [
        { red: "youtube" as const, dia: d },
        { red: "tiktok" as const, dia: d },
      ]),
      { red: "youtube", dia: "2030-01-13" },
      { red: "youtube", dia: "2030-01-15" },
    ];
    expect(tramosDeHuecos(huecos, ["youtube", "tiktok"])).toEqual([
      { tipo: "hueco", dia: "2030-01-10", hasta: "2030-01-12", redes: ["youtube", "tiktok"] },
      { tipo: "hueco", dia: "2030-01-13", hasta: "2030-01-13", redes: ["youtube"] },
      { tipo: "hueco", dia: "2030-01-15", hasta: "2030-01-15", redes: ["youtube"] },
    ]);
    // Con un filtro de red solo cuentan los huecos de esa red: los días 10 a 13 y 15 → dos tramos.
    expect(tramosDeHuecos(huecos, ["youtube"])).toEqual([
      { tipo: "hueco", dia: "2030-01-10", hasta: "2030-01-13", redes: ["youtube"] },
      { tipo: "hueco", dia: "2030-01-15", hasta: "2030-01-15", redes: ["youtube"] },
    ]);
  });

  it("sin huecos cuando hay filtro de estado o de texto", () => {
    const filas = filasDeMatriz(episodios, [{ red: "youtube", dia: dia(2) }], ["youtube"], false);
    expect(filas.every((f) => f.tipo === "episodio")).toBe(true);
  });

  it("ordenCronologico desempata por número", () => {
    const mismos = [2, 1].map((n) =>
      vistaDe(crearEpisodio({ numero: n, fechaHora: fechaRelativa(3) })),
    );
    expect(ordenCronologico(mismos).map((e) => e.numero)).toEqual([1, 2]);
  });
});

describe("frase de situación", () => {
  it("cuenta por confirmar y problemas, y dice hasta cuándo hay contenido", () => {
    const vistas = [
      vistaDe(crearEpisodio({ numero: 1, fechaHora: fechaRelativa(1) })),
      vistaDe(crearEpisodio({ numero: 2, fechaHora: fechaRelativa(15) })),
    ];
    const resumen = resumenDe(vistas);
    // Todo el contenido es de borrador y futuro: sin problemas.
    expect(fraseDeSituacion(resumen, vistas)).toBe("Sin problemas · contenido hasta el 25 ene");
  });

  it("pluraliza y antepone los pendientes", () => {
    const vistas = [vistaDe(crearEpisodio({ numero: 1, fechaHora: fechaRelativa(1) }))];
    const base = resumenDe(vistas);
    const resumen: Resumen = {
      ...base,
      kpis: {
        ...base.kpis,
        youtube: { ...base.kpis.youtube, porConfirmar: 3, problemas: 1 },
        tiktok: { ...base.kpis.tiktok, problemas: 1 },
      },
    };
    expect(fraseDeSituacion(resumen, vistas)).toBe(
      "3 por confirmar · 2 problemas · contenido hasta el 11 ene",
    );
    const uno = {
      ...base,
      kpis: { ...base.kpis, youtube: { ...base.kpis.youtube, problemas: 1 } },
    };
    expect(fraseDeSituacion(uno, vistas)).toContain("1 problema ·");
  });

  it("sin episodios", () => {
    expect(fraseDeSituacion(resumenDe([]), [])).toBe("Aún no hay episodios");
  });
});

describe("calendario", () => {
  it("un mes que empieza en domingo (octubre de 2023) arranca la primera semana en lunes anterior", () => {
    expect(diaDeSemana("2023-10-01")).toBe(6);
    const semanas = semanasDelMes("2023-10");
    expect(semanas[0]).toEqual([
      "2023-09-25",
      "2023-09-26",
      "2023-09-27",
      "2023-09-28",
      "2023-09-29",
      "2023-09-30",
      "2023-10-01",
    ]);
    expect(semanas.at(-1)?.at(-1)).toBe("2023-11-05");
    expect(semanas).toHaveLength(6);
    expect(semanas.every((s) => s.length === 7)).toBe(true);
  });

  it("febrero: 28 días normal (4 semanas si empieza en lunes) y 29 en bisiesto", () => {
    // Febrero de 2027 empieza en lunes y tiene 28 días: exactamente 4 semanas.
    expect(diaDeSemana("2027-02-01")).toBe(0);
    const normal = semanasDelMes("2027-02");
    expect(normal).toHaveLength(4);
    expect(normal.flat().filter((d) => d.startsWith("2027-02"))).toHaveLength(28);

    const bisiesto = semanasDelMes("2028-02").flat();
    expect(bisiesto).toContain("2028-02-29");
    expect(bisiesto.filter((d) => d.startsWith("2028-02"))).toHaveLength(29);
    expect(bisiesto).not.toContain("2028-02-30");
  });

  it("cambio de año en ambos sentidos", () => {
    expect(sumarMeses("2029-12", 1)).toBe("2030-01");
    expect(sumarMeses("2030-01", -1)).toBe("2029-12");
    expect(sumarMeses("2030-01", 13)).toBe("2031-02");
    expect(sumarMeses("2030-03", -15)).toBe("2028-12");
    expect(nombreMes("2030-01")).toBe("enero de 2030");
    expect(esMes("2030-00")).toBe(false);
    expect(esMes("2030-12")).toBe(true);
    expect(esMes("2030-13")).toBe(false);
  });

  it("esMes acota el año: 0000 y 9999 no valen, los extremos admitidos sí", () => {
    expect(esMes("0000-01")).toBe(false);
    expect(esMes("9999-12")).toBe(false);
    expect(esMes("1999-12")).toBe(false);
    expect(esMes("2000-01")).toBe(true);
    expect(esMes("2100-12")).toBe(true);
    expect(esMes("2101-01")).toBe(false);
  });

  it("el mes actual se calcula en CDMX: la noche del 31 aún es diciembre", () => {
    // 2030-01-01T04:30Z es 31 de diciembre, 22:30 en CDMX.
    expect(mesActual(new Date("2030-01-01T04:30:00Z"))).toBe("2029-12");
    expect(mesActual(new Date("2030-01-01T06:00:00Z"))).toBe("2030-01");
  });

  it("una hora cercana a medianoche cae en el día de CDMX, no en el de UTC", () => {
    const tarde = vistaDe(crearEpisodio({ numero: 1, fechaHora: "2030-01-15T23:30:00-06:00" }));
    const madrugada = vistaDe(crearEpisodio({ numero: 2, fechaHora: "2030-01-16T00:15:00-06:00" }));
    const chips = chipsPorDia([tarde, madrugada]);
    expect([...chips.keys()].sort()).toEqual(["2030-01-15", "2030-01-16"]);
    expect(chips.get("2030-01-15")?.[0]?.episodioId).toBe(tarde.id);
    expect(chips.get("2030-01-16")?.[0]?.episodioId).toBe(madrugada.id);
    expect(horaCdmx("2030-01-15T23:30:00-06:00")).toBe("23:30");
    expect(horaCdmx("2030-01-16T00:15:00-06:00")).toBe("00:15");
  });

  it("una red con fecha propia añade su chip en el otro día", () => {
    const vista = vistaDe(
      crearEpisodio({
        numero: 1,
        fechaHora: "2030-01-15T15:00:00-06:00",
        redes: { facebook: { fechaHora: "2030-01-17T10:00:00-06:00" } },
      }),
    );
    const chips = chipsPorDia([vista]);
    expect(chips.get("2030-01-15")?.[0]?.redes).toEqual(["youtube", "tiktok", "instagram"]);
    expect(chips.get("2030-01-17")?.[0]?.redes).toEqual(["facebook"]);
  });

  it("etiquetas en español", () => {
    expect(etiquetaDia("2030-01-11")).toBe("vie 11 ene");
  });
});
