/**
 * `globalSetup` de Playwright: levanta `main.ts` en el puerto 8791 con una raíz de contenido y
 * una base temporales, entorno limpio y publicación en `simulador`. Nunca toca `../content-creator`.
 */
import { lanzarServidor } from "./lanzador.ts";

export const PUERTO_E2E = 8791;
/** Nombre de la variable (solo del proceso de Playwright, nunca del servidor) con la raíz sintética. */
export const VARIABLE_RAIZ_E2E = "E2E_RAIZ_CONTENIDO";

export default async function globalSetup(): Promise<() => Promise<void>> {
  const servidor = await lanzarServidor({ puerto: PUERTO_E2E, episodios: 16 });
  // Los specs que tocan la carpeta de contenido (sincronizar, descubrir) leen la ruta de aquí.
  process.env[VARIABLE_RAIZ_E2E] = servidor.raiz.raiz;
  return servidor.detener;
}
