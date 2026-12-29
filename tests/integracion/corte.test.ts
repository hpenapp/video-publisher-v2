import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, writeFileSync } from "node:fs";
import { mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { afterEach, describe, expect, it } from "vitest";
import { abrirAlmacenSqlite, EN_MEMORIA } from "../../src/server/almacen/sqlite.ts";
import {
  confirmarCorte,
  informeCorte,
  PALABRA_CORTE,
  puertoEscuchando,
  revertirCorte,
} from "../../src/server/casos/corte.ts";
import { exportarV1 } from "../../src/server/casos/exportar-v1.ts";
import { aplicar, leerOrigen, planear } from "../../src/server/casos/importar-v1.ts";
import { carpetasProtegidas, exigirFuera } from "../../src/server/casos/rutas-protegidas.ts";
import { type Almacen, leerModo } from "../../src/server/puertos/almacen.ts";
import { AHORA } from "../apoyo/fabricas.ts";
import { entornoLimpio } from "../apoyo/guardia.ts";
import { crearRaiz, type ItemV1, type Raiz } from "../apoyo/raiz.ts";
import { crearTrabajo } from "./almacen.contrato.ts";

const RELOJ = { ahora: () => AHORA };
const sha = async (ruta: string) =>
  createHash("sha256")
    .update(await readFile(ruta))
    .digest("hex");

const pendientes: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const limpiar of pendientes.splice(0).reverse()) await limpiar();
});

async function importar(raiz: string, almacen: Almacen) {
  const origen = await leerOrigen(raiz);
  const plan = await almacen.leer((tx) => planear(origen, tx));
  return aplicar(plan, almacen, RELOJ);
}

async function montar(episodios = 3) {
  const raiz = await crearRaiz({ episodios });
  pendientes.push(() => raiz.borrar());
  const datos = path.join(raiz.base, "data");
  const almacen = abrirAlmacenSqlite({ ruta: path.join(datos, "base.sqlite"), reloj: RELOJ });
  pendientes.push(() => almacen.cerrar());
  await importar(raiz.raiz, almacen);
  const deps = {
    almacen,
    raizContenido: raiz.raiz,
    dirRespaldos: path.join(datos, "respaldos"),
    v1Escuchando: async () => false,
    reloj: RELOJ,
  };
  const modo = () => almacen.leer(leerModo);
  return { raiz, datos, almacen, deps, modo };
}

const respaldos = (carpeta: string) => readdir(carpeta).catch(() => []);

async function nadaEscrito({ almacen, deps, modo }: Awaited<ReturnType<typeof montar>>) {
  expect(await modo()).toBe("convivencia");
  expect(await respaldos(deps.dirRespaldos)).toEqual([]);
  const { eventos } = await almacen.leer((tx) => tx.bitacora.listar({ evento: "corte" }));
  expect(eventos).toEqual([]);
}

describe("corte definitivo", () => {
  it("informar no escribe nada", async () => {
    const banco = await montar();
    const informe = await informeCorte(banco.deps);
    expect(informe).toMatchObject({ modo: "convivencia", listo: true });
    expect(informe.requisitos.map((r) => r.cumplido)).toEqual([true, true, true]);
    await nadaEscrito(banco);
  });

  it("exige la palabra exacta", async () => {
    const banco = await montar();
    await expect(confirmarCorte(banco.deps, "corte-definitivo")).rejects.toMatchObject({
      codigo: "datos_invalidos",
    });
    await nadaEscrito(banco);
  });

  type Banco = Awaited<ReturnType<typeof montar>>;
  it.each<[string, string, (banco: Banco) => Promise<unknown>]>([
    [
      "v1 activo",
      "v1_cerrada",
      async (b) => {
        b.deps.v1Escuchando = async () => true;
      },
    ],
    [
      "novedades en v1",
      "importacion_al_dia",
      async (b) => {
        (b.raiz.cola.items[2] as ItemV1).redes.tiktok.nota = "cambio";
        await b.raiz.guardarCola();
      },
    ],
    [
      "un conflicto",
      "importacion_al_dia",
      async (b) => {
        (b.raiz.cola.items[2] as ItemV1).redes.tiktok.nota = "de v1";
        await b.raiz.guardarCola();
        await b.almacen.transaccion(async (tx) => {
          const episodio = (await tx.episodios.listar())[2];
          if (!episodio) throw new Error("falta el episodio");
          episodio.redes.tiktok.nota = "de v2";
          await tx.episodios.actualizar(episodio, episodio.version);
        });
      },
    ],
    ["cola.json roto", "importacion_al_dia", (b) => writeFile(b.raiz.rutaCola, "{")],
    [
      "un trabajo abierto",
      "sin_trabajos_abiertos",
      (b) =>
        b.almacen.transaccion((tx) =>
          tx.trabajos.crear(crearTrabajo({ episodioId: "ep01-animal-1", estado: "incierto" })),
        ),
    ],
  ])("se bloquea con %s", async (_nombre, requisito, preparar) => {
    const banco = await montar();
    await preparar(banco);
    const informe = await informeCorte(banco.deps);
    expect(informe.listo).toBe(false);
    expect(informe.requisitos.filter((r) => !r.cumplido).map((r) => r.clave)).toEqual([requisito]);
    await expect(confirmarCorte(banco.deps, PALABRA_CORTE)).rejects.toMatchObject({
      codigo: "bloqueado",
    });
    await nadaEscrito(banco);
  });

  it("respalda con verificación, pasa a independiente y se puede revertir", async () => {
    const { raiz, almacen, deps, modo } = await montar();
    const arbol = await raiz.huellaArbol();
    const { carpeta, base, archivos } = await confirmarCorte(deps, PALABRA_CORTE);

    expect(await modo()).toBe("independiente");
    expect(path.basename(carpeta)).toMatch(/^corte-2030-01-10T/);
    expect(archivos).toEqual(["cola.json", "bitacora.jsonl"]);
    expect(await sha(path.join(carpeta, "cola.json"))).toBe(await sha(raiz.rutaCola));
    expect(await sha(path.join(carpeta, "bitacora.jsonl"))).toBe(await sha(raiz.rutaBitacora));
    expect(existsSync(base as string)).toBe(true);
    await expect(confirmarCorte(deps, PALABRA_CORTE)).rejects.toThrow("ya está hecho");

    expect(await revertirCorte(deps)).toBe(true);
    expect(await modo()).toBe("convivencia");
    expect(await revertirCorte(deps)).toBe(false);
    const { eventos } = await almacen.leer((tx) => tx.bitacora.listar({ limite: 2 }));
    expect(eventos.map((e) => e.evento)).toEqual(["corte-revertido", "corte"]);
    expect(await raiz.huellaArbol()).toBe(arbol);
  });

  it.each(["rutaCola", "rutaBitacora"] as const)(
    "si la copia no coincide por SHA-256 (%s) no cambia el modo",
    async (archivo) => {
      const { raiz, almacen, deps, modo } = await montar();
      // El reloj se consulta entre la lectura de v1 y la copia: ahí v1 «cambia» el archivo.
      deps.reloj = {
        ahora: () => {
          writeFileSync(raiz[archivo], "\n", { flag: "a" });
          return AHORA;
        },
      };
      await expect(confirmarCorte(deps, PALABRA_CORTE)).rejects.toThrow("no coincide");
      expect(await modo()).toBe("convivencia");
      const { eventos } = await almacen.leer((tx) => tx.bitacora.listar({ evento: "corte" }));
      expect(eventos).toEqual([]);
    },
  );

  it.each([
    ["una subcarpeta del contenido", "content-creator/projects/animal-1"],
    ["la raíz del contenido", "content-creator"],
  ])("rechaza respaldos tras una junction a %s", async (_nombre, objetivo) => {
    const banco = await montar();
    const { raiz, deps } = banco;
    const atajo = path.join(raiz.base, "atajo");
    await symlink(path.join(raiz.base, ...objetivo.split("/")), atajo, "junction");
    const arbol = await raiz.huellaArbol();
    for (const dirRespaldos of [atajo, path.join(atajo, "respaldos")]) {
      await expect(confirmarCorte({ ...deps, dirRespaldos }, PALABRA_CORTE)).rejects.toMatchObject({
        codigo: "ruta_prohibida",
      });
    }
    expect(await raiz.huellaArbol()).toBe(arbol);
    await nadaEscrito(banco);
  });

  it("protege la carpeta hermana video-publisher sin depender del CLI", async () => {
    const banco = await montar();
    const { raiz, deps } = banco;
    // También la hermana del repositorio (solo se compara el texto; no se toca).
    expect(carpetasProtegidas(raiz.raiz)).toContain(
      fileURLToPath(new URL("../../../video-publisher", import.meta.url)),
    );
    const v1 = path.join(raiz.base, "video-publisher");
    await mkdir(path.join(v1, "static"), { recursive: true });
    const atajo = path.join(raiz.base, "atajo-v1");
    await symlink(path.join(v1, "static"), atajo, "junction");
    for (const dirRespaldos of [v1, path.join(v1, "respaldos"), atajo]) {
      await expect(confirmarCorte({ ...deps, dirRespaldos }, PALABRA_CORTE)).rejects.toMatchObject({
        codigo: "ruta_prohibida",
      });
    }
    expect(await readdir(v1, { recursive: true })).toEqual(["static"]);
    await nadaEscrito(banco);
  });

  it("detecta si un puerto local escucha", async () => {
    const servidor = net.createServer();
    await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
    const { port } = servidor.address() as net.AddressInfo;
    expect(await puertoEscuchando(port)).toBe(true);
    await new Promise((listo) => servidor.close(listo));
    expect(await puertoEscuchando(port)).toBe(false);
  });
});

describe("exportar a formato v1", () => {
  const protegidas = (raiz: Raiz) => [raiz.raiz, path.join(raiz.base, "video-publisher")];

  it("rechaza destinos dentro del contenido o de la app v1, también por junction", async () => {
    const { raiz, almacen } = await montar();
    const v1 = path.join(raiz.base, "video-publisher");
    await mkdir(v1);
    const atajo = path.join(raiz.base, "atajo");
    await symlink(raiz.raiz, atajo, "junction");
    const arbol = await raiz.huellaArbol();

    for (const salida of [
      raiz.raiz,
      path.join(raiz.raiz, "projects", "publicacion"),
      path.join(raiz.raiz, "nueva", "carpeta"),
      path.join(raiz.raiz.toUpperCase(), "x"),
      v1,
      path.join(v1, "datos"),
      atajo,
      path.join(atajo, "projects", "nueva"),
    ]) {
      await expect(
        exportarV1({ almacen, salida, protegidas: protegidas(raiz) }),
      ).rejects.toMatchObject({ codigo: "ruta_prohibida" });
    }
    expect(await raiz.huellaArbol()).toBe(arbol);
    expect(await readdir(v1)).toEqual([]);
  });

  it("rechaza una junction que apunta a una subcarpeta protegida", async () => {
    const { raiz, almacen } = await montar();
    const v1 = path.join(raiz.base, "video-publisher");
    await mkdir(path.join(v1, "static"), { recursive: true });
    const atajos = {
      contenido: path.join(raiz.base, "atajo-contenido"),
      v1: path.join(raiz.base, "atajo-v1"),
    };
    await symlink(path.join(raiz.raiz, "projects", "animal-1"), atajos.contenido, "junction");
    await symlink(path.join(v1, "static"), atajos.v1, "junction");
    const arbol = await raiz.huellaArbol();

    for (const salida of [
      atajos.contenido,
      path.join(atajos.contenido, "out"),
      path.join(atajos.contenido, "nueva", "carpeta"),
      atajos.v1,
      path.join(atajos.v1, "nueva"),
    ]) {
      await expect(
        exportarV1({ almacen, salida, protegidas: protegidas(raiz) }),
      ).rejects.toMatchObject({ codigo: "ruta_prohibida" });
    }
    expect(await raiz.huellaArbol()).toBe(arbol);
    expect(await readdir(v1, { recursive: true })).toEqual(["static"]);
  });

  it("rechaza escribir a través de una junction colgante", async () => {
    const { raiz } = await montar();
    const atajo = path.join(raiz.base, "colgante");
    await symlink(path.join(raiz.raiz, "todavia-no-existe"), atajo, "junction");
    await expect(exigirFuera(path.join(atajo, "x"), [raiz.raiz])).rejects.toMatchObject({
      codigo: "ruta_prohibida",
    });
  });

  it("no sobrescribe un archivo existente", async () => {
    const { raiz, almacen } = await montar();
    const salida = path.join(raiz.base, "salida");
    await mkdir(salida);
    await writeFile(path.join(salida, "cola.json"), "mío");
    await expect(
      exportarV1({ almacen, salida, protegidas: protegidas(raiz) }),
    ).rejects.toMatchObject({ codigo: "bloqueado" });
    expect(await readFile(path.join(salida, "cola.json"), "utf8")).toBe("mío");
  });

  it("exportado y reimportado en una base nueva es equivalente", async () => {
    const { raiz, almacen } = await montar(18);
    const salida = path.join(raiz.base, "salida");
    const resultado = await exportarV1({ almacen, salida, protegidas: protegidas(raiz) });
    expect(resultado).toMatchObject({ episodios: 18, avisos: [] });

    const exportada = JSON.parse(await readFile(resultado.archivo, "utf8")) as unknown;
    expect(exportada).toMatchObject({ version: 1, marca: "pioexplora" });

    const otra = await crearRaiz({ episodios: 0 });
    pendientes.push(() => otra.borrar());
    await writeFile(otra.rutaCola, await readFile(resultado.archivo));
    const nueva = abrirAlmacenSqlite({ ruta: EN_MEMORIA, reloj: RELOJ });
    pendientes.push(() => nueva.cerrar());
    await importar(otra.raiz, nueva);
    const listar = (a: Almacen) => a.leer((tx) => tx.episodios.listar());
    expect(await listar(nueva)).toEqual(await listar(almacen));
  });

  it("deja fuera los episodios de out/ y avisa de cuáles y de los huecos", async () => {
    const { raiz, almacen } = await montar();
    await almacen.transaccion(async (tx) => {
      const episodio = (await tx.episodios.listar()).find((e) => e.numero === 2);
      if (!episodio) throw new Error("falta el episodio");
      episodio.video = "out/002-leon/002-leon-v1.mp4";
      await tx.episodios.actualizar(episodio, episodio.version);
    });
    const salida = path.join(raiz.base, "salida");
    const resultado = await exportarV1({ almacen, salida, protegidas: protegidas(raiz) });

    expect(resultado.episodios).toBe(2);
    expect(resultado.avisos).toEqual([
      expect.stringContaining("ep02-animal-2 (episodio 2) NO se exportó"),
      expect.stringContaining("faltan 2."),
    ]);
    expect(await readFile(resultado.archivo, "utf8")).not.toContain("out/002-leon");
  });

  it("avisa de las fechas por red, que v1 no representa", async () => {
    const { raiz, almacen } = await montar();
    await almacen.transaccion(async (tx) => {
      const episodio = (await tx.episodios.listar())[2];
      if (!episodio) throw new Error("falta el episodio");
      episodio.redes.tiktok.fechaHora = "2030-02-01T15:00:00-06:00";
      episodio.portada = null;
      await tx.episodios.actualizar(episodio, episodio.version);
    });
    const salida = path.join(raiz.base, "salida");
    const { avisos } = await exportarV1({ almacen, salida, protegidas: protegidas(raiz) });
    expect(avisos).toEqual([
      expect.stringContaining("ep03-animal-3 / TikTok"),
      expect.stringContaining("portada"),
    ]);
  });
});

describe("comandos como procesos hijo, con entorno limpio y raíz temporal", () => {
  const archivo = (relativa: string) => fileURLToPath(new URL(relativa, import.meta.url));
  const precarga = (relativa: string) => pathToFileURL(archivo(relativa)).href;

  async function preparar() {
    const raiz = await crearRaiz({ episodios: 3 });
    pendientes.push(() => raiz.borrar());
    const datos = path.join(raiz.base, "data");
    // Hace de app v1 en el puerto 8787 (desviado por la precarga).
    const v1 = net.createServer((socket) => socket.destroy());
    await new Promise<void>((listo) => v1.listen(0, "127.0.0.1", listo));
    const { port } = v1.address() as net.AddressInfo;
    let encendida = true;
    const apagar = async () => {
      if (!encendida) return;
      encendida = false;
      await new Promise((listo) => v1.close(listo));
    };
    pendientes.push(apagar);

    const correr = async (comando: string, ...argumentos: string[]) => {
      try {
        const { stdout, stderr } = await promisify(execFile)(
          process.execPath,
          [
            "--import",
            precarga("../apoyo/guardia.ts"),
            "--import",
            precarga("../apoyo/cli.ts"),
            archivo(`../../src/server/cli/${comando}.ts`),
            ...argumentos,
          ],
          {
            env: {
              ...entornoLimpio(),
              PRUEBA_RAIZ: raiz.raiz,
              PRUEBA_DATOS: datos,
              PRUEBA_PUERTO_V1: String(port),
            },
          },
        );
        return { codigo: 0, salida: stdout, error: stderr };
      } catch (error) {
        const fallo = error as { code: number; stdout: string; stderr: string };
        return { codigo: fallo.code, salida: fallo.stdout, error: fallo.stderr };
      }
    };
    return { raiz, datos, correr, apagar };
  }

  it("importar, cortar, revertir y exportar de punta a punta", async () => {
    const { raiz, datos, correr, apagar } = await preparar();
    const arbol = await raiz.huellaArbol();

    const vista = await correr("importar");
    expect(vista).toMatchObject({ codigo: 0 });
    expect(vista.salida).toContain(raiz.raiz);
    expect(vista.salida).toContain("Episodios nuevos: 3");
    expect(vista.salida).toContain("no se escribió nada");
    const sinImportar = await correr("corte");
    expect(sinImportar.salida).toContain("Todavía no se puede cortar");
    expect(existsSync(datos)).toBe(false);

    const aplicado = await correr("importar", "--aplicar");
    expect(aplicado.salida).toContain("Importación aplicada");
    expect((await correr("importar", "--aplicar")).salida).toContain("Nada que aplicar");

    const conV1 = await correr("corte", "--confirmar", PALABRA_CORTE);
    expect(conV1.codigo).toBe(1);
    expect(conV1.error).toContain("v1 sigue abierta");
    expect(existsSync(path.join(datos, "respaldos"))).toBe(false);

    await apagar();
    expect((await correr("corte")).salida).toContain(`--confirmar ${PALABRA_CORTE}`);
    const cortado = await correr("corte", "--confirmar", PALABRA_CORTE);
    expect(cortado).toMatchObject({ codigo: 0 });
    expect(cortado.salida).toContain("modo «independiente»");
    expect((await correr("corte", "--revertir")).salida).toContain("«convivencia» restaurado");

    const salida = path.join(raiz.base, "salida");
    expect((await correr("exportar", "--salida", salida)).salida).toContain("3 episodios");
    expect(existsSync(path.join(salida, "cola.json"))).toBe(true);
    const prohibido = await correr("exportar", "--salida", path.join(raiz.raiz, "x"));
    expect(prohibido.codigo).toBe(1);
    expect(prohibido.error).toContain("solo lectura");

    expect(await raiz.huellaArbol()).toBe(arbol);
  }, 60_000);

  it.each([
    ["VP_DATOS apunta a una subcarpeta", "projects/animal-1", "data"],
    ["VP_DATOS apunta a la raíz", "", "data"],
    ["data/respaldos apunta a una subcarpeta", "projects/animal-1", "data/respaldos"],
  ])(
    "rechaza una junction al contenido: %s",
    async (_nombre, objetivo, enlace) => {
      const { raiz, correr } = await preparar();
      const atajo = path.join(raiz.base, ...enlace.split("/"));
      await mkdir(path.dirname(atajo), { recursive: true });
      await symlink(path.join(raiz.raiz, ...objetivo.split("/")), atajo, "junction");
      const arbol = await raiz.huellaArbol();

      for (const argumentos of [["--aplicar"], []]) {
        const resultado = await correr("importar", ...argumentos);
        expect(resultado.codigo).toBe(1);
        expect(resultado.error).toContain("solo lectura");
      }
      expect(await raiz.huellaArbol()).toBe(arbol);
    },
    60_000,
  );

  it("sin base previa, «corte --confirmar» se rechaza y no crea nada", async () => {
    const { raiz, datos, correr, apagar } = await preparar();
    // Sin ítems ni bitácora no habría novedades: nada más impediría el corte.
    raiz.cola.items.length = 0;
    await raiz.guardarCola();
    await writeFile(raiz.rutaBitacora, "");
    await apagar();
    const resultado = await correr("corte", "--confirmar", PALABRA_CORTE);
    expect(resultado.codigo).toBe(1);
    expect(resultado.error).toContain("importar -- --aplicar");
    expect(resultado.salida).not.toContain("Corte hecho");
    expect(existsSync(datos)).toBe(false);
  }, 60_000);

  it("los errores de uso salen con código 1 y sin volcado de pila", async () => {
    const { correr } = await preparar();
    for (const [comando, ...argumentos] of [
      ["importar", "--otra"],
      ["exportar"],
      ["exportar", "--salida", "x"],
      ["corte", "--confirmar", "x", "--revertir"],
    ]) {
      const resultado = await correr(comando as string, ...argumentos);
      expect(resultado.codigo).toBe(1);
      expect(resultado.error).toMatch(/^Error: /);
      expect(resultado.error).not.toContain("    at ");
    }
  }, 60_000);
});
