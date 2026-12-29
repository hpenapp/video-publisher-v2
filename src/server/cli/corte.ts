/** `npm run corte` informa; `-- --confirmar CORTE-DEFINITIVO` corta; `-- --revertir` deshace. */
import { parseArgs } from "node:util";
import {
  confirmarCorte,
  informeCorte,
  PALABRA_CORTE,
  PUERTO_V1,
  puertoEscuchando,
  revertirCorte,
} from "../casos/corte.ts";
import { ErrorDominio } from "../dominio/errores.ts";
import { relojSistema } from "../puertos/reloj.ts";
import { conContexto, decir, ejecutar } from "./comun.ts";

await ejecutar(async () => {
  const { values } = parseArgs({
    options: { confirmar: { type: "string" }, revertir: { type: "boolean", default: false } },
  });
  if (values.confirmar !== undefined && values.revertir) {
    throw new ErrorDominio("datos_invalidos", "Usa --confirmar o --revertir, no ambos.");
  }
  // Nunca crea la base: sin importación previa no hay nada que cortar.
  await conContexto(false, async ({ config, almacen, baseExistia, dirRespaldos }) => {
    if (values.confirmar !== undefined && !baseExistia) {
      throw new ErrorDominio(
        "no_encontrado",
        "No hay base que cortar. Primero: npm run importar -- --aplicar",
      );
    }
    const deps = {
      almacen,
      dirRespaldos,
      raizContenido: config.raizContenido,
      v1Escuchando: () => puertoEscuchando(PUERTO_V1),
      reloj: relojSistema,
    };
    if (values.revertir) {
      decir(
        (await revertirCorte(deps))
          ? "Modo «convivencia» restaurado."
          : "Ya estaba en modo «convivencia»: no se cambió nada.",
      );
    } else if (values.confirmar !== undefined) {
      const { carpeta, base, archivos } = await confirmarCorte(deps, values.confirmar);
      decir(`Copias verificadas (${archivos.join(", ")}) en: ${carpeta}`);
      if (base) decir(`Base respaldada en: ${base}`);
      decir("Corte hecho: modo «independiente».");
    } else {
      const informe = await informeCorte(deps);
      decir(`Modo actual: ${informe.modo}`);
      for (const r of informe.requisitos) decir(`[${r.cumplido ? "ok" : "falta"}] ${r.texto}`);
      decir(
        informe.listo
          ? `Listo. Para cortar: npm run corte -- --confirmar ${PALABRA_CORTE}`
          : "Todavía no se puede cortar. No se escribió nada.",
      );
    }
  });
});
