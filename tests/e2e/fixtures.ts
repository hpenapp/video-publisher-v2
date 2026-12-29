import { test as base, expect } from "@playwright/test";

/**
 * Cada prueba falla si la página registra `console.error`, un `pageerror` o una respuesta ≥ 500.
 * El vigilante es automático: no hay que pedirlo.
 */
export const test = base.extend<{ vigilante: undefined; erroresEsperados: RegExp[] }>({
  /** Errores de consola que la prueba provoca a propósito (p. ej. un servidor caído simulado). */
  erroresEsperados: [[], { option: true }],
  vigilante: [
    async ({ page, erroresEsperados }, use) => {
      const problemas: string[] = [];
      page.on("console", (mensaje) => {
        const texto = mensaje.text();
        if (mensaje.type() === "error" && !erroresEsperados.some((e) => e.test(texto))) {
          problemas.push(`console.error: ${texto}`);
        }
      });
      page.on("pageerror", (error) => problemas.push(`pageerror: ${error.message}`));
      page.on("response", (respuesta) => {
        if (respuesta.status() >= 500) {
          problemas.push(`HTTP ${respuesta.status()}: ${new URL(respuesta.url()).pathname}`);
        }
      });
      await use(undefined);
      expect(problemas, "errores de consola, de página o de servidor").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };

/** Carpeta sintética de contenido que usa el servidor de pruebas (temporal; nunca `../content-creator`). */
export function raizDeContenido(): string {
  const raiz = process.env.E2E_RAIZ_CONTENIDO;
  if (!raiz) throw new Error("Falta la raíz sintética: ¿corrió el globalSetup?");
  return raiz;
}
