/** `npm run lista` muestra qué entraría a «Por revisar» y qué se reenlazaría; `-- --aplicar` lo hace. */
import { parseArgs } from "node:util";
import { sha256DeMedio } from "../casos/hashes.ts";
import { type Problema, reenlazarLista, sincronizarLista } from "../casos/lista.ts";
import { crearMediosDisco } from "../medios/disco.ts";
import { relojSistema } from "../puertos/reloj.ts";
import { conContexto, decir, ejecutar } from "./comun.ts";

const mostrar = (lista: readonly Problema[]) => {
  for (const { donde, motivo } of lista) decir(`  ! ${donde}: ${motivo}`);
};

await ejecutar(async () => {
  const { values } = parseArgs({ options: { aplicar: { type: "boolean", default: false } } });
  const { aplicar } = values;
  await conContexto(aplicar, async ({ config, almacen }) => {
    const medios = crearMediosDisco(config.raizContenido);
    const deps = {
      almacen,
      medios,
      hash: (ruta: string) => sha256DeMedio(medios, ruta),
      reloj: relojSistema,
    };
    decir(`Origen (solo lectura): ${config.raizContenido}`);

    const lista = await sincronizarLista(deps, { aplicar });
    decir(`Entran a «Por revisar»: ${lista.nuevos.length}`);
    for (const id of lista.nuevos) decir(`  + ${id}`);
    if (lista.retirados.length > 0) decir(`Salen de «Por revisar»: ${lista.retirados.join(", ")}`);
    decir(`Por revisar: ${lista.porRevisar}`);
    decir(`Devueltos: ${lista.devueltos}`);
    decir(`Ya en la cola: ${lista.enCola} · sin confirmar: ${lista.sinConfirmar}`);
    decir(`Carpetas con errores: ${lista.errores.length}`);
    mostrar(lista.errores);

    const enlaces = await reenlazarLista(deps, { aplicar });
    decir(`Reenlaces a out/: ${enlaces.reenlazados.length}`);
    for (const id of enlaces.reenlazados) decir(`  ~ ${id}`);
    decir(`Sin reenlazar: ${enlaces.problemas.length}`);
    mostrar(enlaces.problemas);

    for (const aviso of [...lista.avisos, ...enlaces.avisos]) decir(`Aviso: ${aviso}`);
    decir(
      aplicar
        ? "Hecho."
        : "Vista previa: no se escribió nada. Para aplicar: npm run lista -- --aplicar",
    );
  });
});
