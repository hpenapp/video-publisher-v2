import { describe, expect, it } from "vitest";
import {
  diaCdmx,
  esFechaHora,
  formatearFechaHora,
  instante,
  sumarDias,
} from "../../src/compartido/fechas.ts";

describe("esFechaHora", () => {
  it.each(["2030-01-15T15:00:00-06:00", "2028-02-29T00:00:00-06:00", "2030-12-31T23:59:00-06:00"])(
    "acepta %s",
    (valor) => expect(esFechaHora(valor)).toBe(true),
  );

  it.each([
    "2030-02-30T10:00:00-06:00",
    "2030-02-29T10:00:00-06:00",
    "2100-02-29T10:00:00-06:00",
    "2030-04-31T10:00:00-06:00",
    "2030-13-01T10:00:00-06:00",
    "2030-00-10T10:00:00-06:00",
    "2030-01-00T10:00:00-06:00",
    "2030-01-15T24:00:00-06:00",
    "2030-01-15T10:60:00-06:00",
    "2030-01-15T10:00:30-06:00",
    "2030-01-15T10:00-06:00",
    "2030-01-15T10:00:00Z",
    "2030-01-15T10:00:00-05:00",
    "2030-01-15 10:00:00-06:00",
    "2030-1-15T10:00:00-06:00",
    " 2030-01-15T10:00:00-06:00",
    "2030-01-15T10:00:00-06:00\n",
    "",
  ])("rechaza «%s»", (valor) => expect(esFechaHora(valor)).toBe(false));
});

describe("zona CDMX", () => {
  it("a las 18:00 de CDMX ya es el día siguiente en UTC", () => {
    const antes = "2030-01-15T17:59:00-06:00";
    const despues = "2030-01-15T18:00:00-06:00";
    expect(new Date(instante(antes)).toISOString()).toBe("2030-01-15T23:59:00.000Z");
    expect(new Date(instante(despues)).toISOString()).toBe("2030-01-16T00:00:00.000Z");
    expect(diaCdmx(antes)).toBe("2030-01-15");
    expect(diaCdmx(despues)).toBe("2030-01-15");
    expect(diaCdmx(new Date("2030-01-16T05:59:00Z"))).toBe("2030-01-15");
    expect(diaCdmx(new Date("2030-01-16T06:00:00Z"))).toBe("2030-01-16");
  });

  it("no aplica horario de verano", () => {
    expect(diaCdmx(new Date("2030-07-16T05:30:00Z"))).toBe("2030-07-15");
  });

  it("suma días cruzando mes, año y bisiesto", () => {
    expect(sumarDias("2028-02-28", 1)).toBe("2028-02-29");
    expect(sumarDias("2030-02-28", 1)).toBe("2030-03-01");
    expect(sumarDias("2030-12-31", 1)).toBe("2031-01-01");
    expect(sumarDias("2030-01-01", -1)).toBe("2029-12-31");
  });

  it("formatea para mostrar", () => {
    expect(formatearFechaHora("2030-01-15T15:00:00-06:00")).toMatch(/15 ene 2030.*3:00/);
  });
});
