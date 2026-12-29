import { describe, expect, it } from "vitest";
import { ocultar, ocultarDatos } from "../../src/server/seguridad/ocultar.ts";

// Valores inventados.
const SECRETO = "ficticio/AbC+123 =&xyz";
const CLAVE = "contraseña-de-prueba";
const ENTORNO = {
  META_PAGE_ACCESS_TOKEN: SECRETO,
  VP_ACCESO_CLAVE: CLAVE,
  TIKTOK_CLIENT_SECRET: "corto",
  YOUTUBE_CLIENT_ID: "identificador-publico",
  OTRA_TOKEN: "ajeno-no-se-toca",
};

describe("ocultar", () => {
  it("tapa el valor plano y varias apariciones", () => {
    expect(ocultar(`fallo ${SECRETO} y ${CLAVE} y ${SECRETO}`, ENTORNO)).toBe(
      "fallo *** y *** y ***",
    );
  });

  it.each([
    ["encodeURIComponent", encodeURIComponent(SECRETO)],
    ["formulario", new URLSearchParams({ v: SECRETO }).toString().slice(2)],
    ["clave codificada", encodeURIComponent(CLAVE)],
  ])("tapa la forma codificada (%s)", (_nombre, codificado) => {
    expect(ocultar(`https://ejemplo.invalid/?q=${codificado}&b=1`, ENTORNO)).toBe(
      "https://ejemplo.invalid/?q=***&b=1",
    );
  });

  it("no toca valores cortos, nombres sin TOKEN/SECRET/CLAVE ni prefijos ajenos", () => {
    const texto = "corto identificador-publico ajeno-no-se-toca";
    expect(ocultar(texto, ENTORNO)).toBe(texto);
  });

  it.each(["access_token", "refresh_token", "client_secret", "upload_token", "upload_id"])(
    "tapa el parámetro %s en URL y en JSON",
    (nombre) => {
      expect(ocultar(`https://ejemplo.invalid/u?${nombre}=abc123DEF&x=1`, {})).toBe(
        `https://ejemplo.invalid/u?${nombre}=***&x=1`,
      );
      expect(ocultar(`{"${nombre}":"abc123DEF","x":1}`, {})).toBe(`{"${nombre}":"***","x":1}`);
      expect(ocultar(JSON.stringify(JSON.stringify({ [nombre]: "abc123DEF" })), {})).not.toContain(
        "abc123DEF",
      );
      expect(ocultar(`u%3F${nombre}%3Dabc123DEF%26x%3D1`, {})).toBe(`u%3F${nombre}%3D***%26x%3D1`);
    },
  );

  it.each([
    "Authorization: Bearer ya29.abc-DEF_123",
    "authorization: OAuth EAAB123456789",
    '{"Authorization":"Bearer ya29.abc-DEF_123"}',
    "Authorization=Basic dXN1YXJpbzpjbGF2ZQ==",
    '["Authorization","Bearer ya29.abc-DEF_123"]',
  ])("tapa la cabecera en «%s»", (texto) => {
    const limpio = ocultar(texto, {});
    expect(limpio).toContain("***");
    expect(limpio).not.toMatch(/ya29|EAAB|dXN1YXJp/);
  });

  it("tapa secretos en datos anidados y en errores, sin mutar el original", () => {
    const original = {
      nivel: [{ otro: { mensaje: `dio ${SECRETO}` }, cabeceras: { Authorization: "Bearer x" } }],
      access_token: "x",
      error: new Error(`no: ${CLAVE}`, { cause: new Error(SECRETO) }),
      n: 3,
      nulo: null,
    };
    const limpio = ocultarDatos(original, ENTORNO);
    expect(limpio).toMatchObject({
      nivel: [{ otro: { mensaje: "dio ***" }, cabeceras: { Authorization: "***" } }],
      access_token: "***",
      error: { name: "Error", message: "no: ***", cause: { message: "***" } },
      n: 3,
      nulo: null,
    });
    const json = JSON.stringify(limpio);
    expect(json).not.toContain(SECRETO);
    expect(json).not.toContain(CLAVE);
    expect(original.access_token).toBe("x");
  });

  it("tapa un secreto escapado dentro de un JSON anidado", () => {
    const secreto = 'ficticio"con\\comillas';
    const entorno = { VP_ACCESO_CLAVE: secreto };
    expect(ocultar(JSON.stringify({ a: { b: secreto } }), entorno)).toBe('{"a":{"b":"***"}}');
  });

  it.each([
    '["Authorization","Bearer abcdefghijklmnop"]',
    '["authorization", "abcdefghijklmnop"]',
    JSON.stringify(JSON.stringify(["Authorization", "Bearer abcdefghijklmnop"])),
  ])("tapa un token sin dígitos en un arreglo: «%s»", (texto) => {
    const limpio = ocultar(texto, {});
    expect(limpio).toContain("***");
    expect(limpio).not.toContain("abcdefghijklmnop");
  });

  it("tapa la codificación URL con hexadecimales en minúscula", () => {
    const minusculas = (texto: string) =>
      texto.replace(/%[0-9A-F]{2}/g, (hex) => hex.toLowerCase());
    for (const codificado of [
      minusculas(encodeURIComponent(SECRETO)),
      minusculas(new URLSearchParams({ v: SECRETO }).toString().slice(2)),
    ]) {
      expect(codificado).toContain("%2f");
      expect(ocultar(`q=${codificado}&b=1`, ENTORNO)).toBe("q=***&b=1");
    }
  });

  it("soporta ciclos", () => {
    const ciclo: Record<string, unknown> = {};
    ciclo.yo = ciclo;
    expect(ocultarDatos(ciclo, {})).toEqual({ yo: "[circular]" });
  });
});
