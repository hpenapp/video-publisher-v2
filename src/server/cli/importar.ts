/** `npm run importar` muestra el plan; `-- --aplicar` respalda la base y lo aplica. */
import { parseArgs } from "node:util";
import { NOMBRES_RED } from "../../compartido/redes.ts";
import {
  aplicar,
  type CambioImportacion,
  hayEscrituras,
  leerOrigen,
  type PlanImportacion,
  planear,
} from "../casos/importar-v1.ts";
import { relojSistema } from "../puertos/reloj.ts";
import { conContexto, decir, ejecutar } from "./comun.ts";

const donde = ({ episodioId, red }: CambioImportacion) =>
  `${episodioId} (${red ? NOMBRES_RED[red] : "contenido"})`;

function mostrar(plan: PlanImportacion): void {
  decir(`Episodios nuevos: ${plan.nuevos.length}`);
  for (const id of plan.nuevos) decir(`  + ${id}`);
  decir(`Cambios desde v1: ${plan.actualizados.length}`);
  for (const cambio of plan.actualizados) decir(`  ~ ${donde(cambio)}`);
  decir(`Episodios sin cambios: ${plan.sinCambios.length}`);
  decir(`Eventos de bitácora nuevos: ${plan.eventosNuevos.length}`);
  decir(`Conflictos: ${plan.conflictos.length}`);
  for (const conflicto of plan.conflictos) decir(`  ! ${donde(conflicto)}: ${conflicto.motivo}`);
  for (const aviso of plan.avisos) decir(`Aviso: ${aviso}`);
}

await ejecutar(async () => {
  const { values } = parseArgs({ options: { aplicar: { type: "boolean", default: false } } });
  await conContexto(values.aplicar, async ({ config, almacen, baseExistia }) => {
    decir(`Origen (solo lectura): ${config.raizContenido}`);
    const origen = await leerOrigen(config.raizContenido);
    const plan = await almacen.leer((tx) => planear(origen, tx));
    mostrar(plan);
    if (!values.aplicar) {
      decir("Vista previa: no se escribió nada. Para aplicar: npm run importar -- --aplicar");
    } else if (!hayEscrituras(plan)) {
      decir("Nada que aplicar.");
    } else {
      const respaldo = baseExistia ? await almacen.respaldar("antes-de-importar") : null;
      if (respaldo) decir(`Base respaldada en: ${respaldo}`);
      await aplicar(plan, almacen, relojSistema);
      decir("Importación aplicada.");
    }
  });
});
