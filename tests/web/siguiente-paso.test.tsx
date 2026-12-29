import { describe, expect, it } from "vitest";
import type { SiguientePaso } from "../../src/web/api/tipos.ts";
import {
  type EntradaPaso,
  siguientePaso,
  type TipoPaso,
} from "../../src/web/estudio/siguientePaso.ts";

type Esperado = TipoPaso;
/** Resultados esperados por cada paso del servidor, en este orden. */
const ORDEN_SERVIDOR: SiguientePaso[] = ["corregir", "aprobar", "programar", "manual", "ninguno"];

const todos = (tipo: Esperado): Esperado[] => [tipo, tipo, tipo, tipo, tipo];
const NORMAL: Esperado[] = ["corregir", "aprobar", "programar", "copiar", "listo"];
const CON_ERRORES: Esperado[] = ["corregir", "corregir", "corregir", "copiar", "listo"];

/**
 * Tabla explícita y exhaustiva (16 × 5 = 80 combinaciones), escrita a mano a partir de la regla
 * de prioridad, sin recalcularla: guardar > subiendo > corregir (servidor) > corregir (errores
 * locales, solo si se puede editar) > el paso del servidor.
 */
const TABLA: {
  sucio: boolean;
  hayErrores: boolean;
  soloLectura: boolean;
  subiendo: boolean;
  esperado: Esperado[];
}[] = [
  { sucio: false, hayErrores: false, soloLectura: false, subiendo: false, esperado: NORMAL },
  {
    sucio: false,
    hayErrores: false,
    soloLectura: false,
    subiendo: true,
    esperado: todos("subiendo"),
  },
  { sucio: false, hayErrores: false, soloLectura: true, subiendo: false, esperado: NORMAL },
  {
    sucio: false,
    hayErrores: false,
    soloLectura: true,
    subiendo: true,
    esperado: todos("subiendo"),
  },
  { sucio: false, hayErrores: true, soloLectura: false, subiendo: false, esperado: CON_ERRORES },
  {
    sucio: false,
    hayErrores: true,
    soloLectura: false,
    subiendo: true,
    esperado: todos("subiendo"),
  },
  { sucio: false, hayErrores: true, soloLectura: true, subiendo: false, esperado: NORMAL },
  {
    sucio: false,
    hayErrores: true,
    soloLectura: true,
    subiendo: true,
    esperado: todos("subiendo"),
  },
  {
    sucio: true,
    hayErrores: false,
    soloLectura: false,
    subiendo: false,
    esperado: todos("guardar"),
  },
  {
    sucio: true,
    hayErrores: false,
    soloLectura: false,
    subiendo: true,
    esperado: todos("guardar"),
  },
  { sucio: true, hayErrores: false, soloLectura: true, subiendo: false, esperado: NORMAL },
  {
    sucio: true,
    hayErrores: false,
    soloLectura: true,
    subiendo: true,
    esperado: todos("subiendo"),
  },
  {
    sucio: true,
    hayErrores: true,
    soloLectura: false,
    subiendo: false,
    esperado: todos("guardar"),
  },
  { sucio: true, hayErrores: true, soloLectura: false, subiendo: true, esperado: todos("guardar") },
  { sucio: true, hayErrores: true, soloLectura: true, subiendo: false, esperado: NORMAL },
  { sucio: true, hayErrores: true, soloLectura: true, subiendo: true, esperado: todos("subiendo") },
];

const FILAS = TABLA.flatMap(({ esperado, ...entrada }) =>
  ORDEN_SERVIDOR.map((servidor, indice) => ({
    entrada: { ...entrada, servidor },
    esperado: esperado[indice] as Esperado,
  })),
);

describe("siguientePaso", () => {
  it("la tabla explícita cubre las 80 combinaciones sin repetir ninguna", () => {
    expect(FILAS).toHaveLength(80);
    expect(new Set(FILAS.map((f) => JSON.stringify(f.entrada))).size).toBe(80);
  });

  it.each(FILAS.map((f) => [JSON.stringify(f.entrada), f] as const))(
    "%s",
    (_nombre, { entrada, esperado }) => {
      expect(siguientePaso(entrada).tipo).toBe(esperado);
    },
  );

  const base: EntradaPaso = {
    sucio: false,
    hayErrores: false,
    soloLectura: false,
    subiendo: false,
    servidor: "aprobar",
  };

  it.each([
    [{ sucio: true }, "Guardar"],
    [{ sucio: true, hayErrores: true }, "Guardar"],
    [{ servidor: "corregir" }, "Corregir"],
    [{ hayErrores: true }, "Corregir"],
    [{}, "Aprobar"],
    [{ servidor: "programar" }, "Programar / Subir"],
    [{ servidor: "manual", soloLectura: true }, "Copiar texto"],
    [{ servidor: "ninguno" }, "Todo listo"],
    [{ servidor: "ninguno", subiendo: true }, "Subiendo…"],
  ] as [Partial<EntradaPaso>, string][])("%j → %s", (cambios, etiqueta) => {
    expect(siguientePaso({ ...base, ...cambios }).etiqueta).toBe(etiqueta);
  });

  it("solo «Todo listo» y «Subiendo…» no son accionables", () => {
    const sinAccion = new Set<string>();
    for (const { entrada } of FILAS) {
      const paso = siguientePaso(entrada);
      if (!paso.accionable) sinAccion.add(paso.tipo);
    }
    expect([...sinAccion].sort()).toEqual(["listo", "subiendo"]);
  });

  it("sucio en solo lectura no ofrece guardar", () => {
    expect(
      siguientePaso({ ...base, sucio: true, soloLectura: true, servidor: "manual" }).tipo,
    ).toBe("copiar");
  });
});
