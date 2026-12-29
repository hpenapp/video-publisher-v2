/** `npm run exportar -- --salida <carpeta>`: `cola.json` en formato v1. */
import { parseArgs } from "node:util";
import { exportarV1 } from "../casos/exportar-v1.ts";
import { ErrorDominio } from "../dominio/errores.ts";
import { conContexto, decir, ejecutar } from "./comun.ts";

await ejecutar(async () => {
  const { values } = parseArgs({ options: { salida: { type: "string" } } });
  const { salida } = values;
  if (!salida) {
    throw new ErrorDominio("datos_invalidos", "Falta --salida <carpeta>.");
  }
  await conContexto(false, async ({ almacen, baseExistia, protegidas }) => {
    if (!baseExistia) throw new ErrorDominio("no_encontrado", "Todavía no hay base que exportar.");
    const resultado = await exportarV1({ almacen, salida, protegidas });
    for (const aviso of resultado.avisos) decir(`Aviso: ${aviso}`);
    decir(`${resultado.episodios} episodios exportados a: ${resultado.archivo}`);
  });
});
