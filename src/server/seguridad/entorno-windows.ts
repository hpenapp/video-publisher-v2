/**
 * Relectura de las variables de usuario de Windows (plan §7.2): un proceso abierto no ve las
 * nuevas. Solo la compone `main.ts` en modo `real` y solo se refresca al pulsar «Comprobar».
 * La salida de `reg` lleva secretos: nunca se registra ni se incluye en un error.
 */
import { execFile } from "node:child_process";
import {
  crearLectorEntorno,
  type LectorEntorno,
  VARIABLES_PLATAFORMAS,
} from "../puertos/entorno.ts";

/** Devuelve la salida estándar. */
export type Ejecutor = (comando: string, argumentos: string[]) => Promise<string>;

const ejecutarReal: Ejecutor = (comando, argumentos) =>
  new Promise((resolver, rechazar) => {
    execFile(
      comando,
      argumentos,
      { encoding: "utf8", windowsHide: true, timeout: 10_000 },
      (error, salida) =>
        error ? rechazar(new Error("No se pudo leer el registro.")) : resolver(salida),
    );
  });

function valorEn(salida: string, nombre: string): string | undefined {
  const patron = new RegExp(`^[ \\t]+${nombre}[ \\t]+REG_(?:EXPAND_)?SZ[ \\t]+(.*?)\\r?$`, "im");
  return patron.exec(salida)?.[1]?.trim() || undefined;
}

/**
 * Lo leído del registro tiene prioridad y se escribe en `env`, para que `ocultar()` también
 * tape los valores nuevos.
 */
export function crearLectorWindows(
  env: Record<string, string | undefined>,
  ejecutar: Ejecutor = ejecutarReal,
): LectorEntorno {
  return {
    leer: crearLectorEntorno(env).leer,
    async refrescar() {
      for (const nombre of VARIABLES_PLATAFORMAS) {
        try {
          const salida = await ejecutar("reg", ["query", "HKCU\\Environment", "/v", nombre]);
          const valor = valorEn(salida, nombre);
          if (valor !== undefined) env[nombre] = valor;
        } catch {
          // No está en el registro: se queda lo que ya había.
        }
      }
    },
  };
}
