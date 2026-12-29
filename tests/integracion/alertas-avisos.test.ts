/** Paso 6: resumen con credenciales/comentarios y aviso de Windows único (ejecutor falso, nunca PowerShell real). */
import { describe, expect, it } from "vitest";
import { REDES } from "../../src/compartido/redes.ts";
import {
  crearNotificadorWindows,
  type Ejecucion,
  GUION_AVISO,
  limpiarAviso,
  rutaPowerShell,
} from "../../src/server/avisos/windows.ts";
import { crearCasosAlertas, MAXIMO_AVISOS_SUELTOS } from "../../src/server/casos/alertas.ts";
import { crearCasosEpisodios, hashesEnFila } from "../../src/server/casos/episodios.ts";
import { crearServicioHashes } from "../../src/server/casos/hashes.ts";
import { crearMediosDisco } from "../../src/server/medios/disco.ts";
import type { Notificador } from "../../src/server/puertos/notificador.ts";
import type { Publicador, Publicadores } from "../../src/server/puertos/publicador.ts";
import { crearAppPrueba } from "../apoyo/app.ts";
import { AHORA } from "../apoyo/fabricas.ts";

const MINUTO = 60_000;

async function preparar(
  opciones: {
    modo?: "real" | "desactivada";
    /** `null`: sin notificador. */
    notificador?: Notificador | null;
    avisar?: (mensaje: string) => void;
  } = {},
) {
  const prueba = await crearAppPrueba({ episodios: 3 });
  let ahora = AHORA;
  const reloj = { ahora: () => ahora };
  const faltantes: Record<string, string[]> = {};
  const comprobaciones: Record<string, { ok: boolean; mensaje: string } | null> = {};
  let comprobadas = 0;
  const publicadores = Object.fromEntries(
    REDES.map((red) => [
      red,
      {
        red,
        faltantes: () => faltantes[red] ?? [],
        comprobar: async () => {
          comprobadas += 1;
          return comprobaciones[red] ?? null;
        },
      } as unknown as Publicador,
    ]),
  ) as Publicadores;
  const medios = crearMediosDisco(prueba.raiz.raiz);
  const episodios = crearCasosEpisodios({
    almacen: prueba.almacen,
    medios,
    hashes: hashesEnFila(crearServicioHashes(medios, prueba.almacen)),
    reloj,
    entorno: {},
    publicadores,
  });
  const avisos: { titulo: string; texto: string }[] = [];
  const notificador: Notificador | null =
    opciones.notificador === undefined
      ? { avisar: async (aviso) => void avisos.push(aviso) }
      : opciones.notificador;
  const alertas = crearCasosAlertas({
    modo: opciones.modo ?? "real",
    raizContenido: prueba.raiz.raiz,
    almacen: prueba.almacen,
    medios,
    episodios,
    publicadores,
    reloj,
    entorno: {},
    ...(notificador ? { notificador } : {}),
    ...(opciones.avisar ? { avisar: opciones.avisar } : {}),
  });
  return {
    ...prueba,
    alertas,
    avisos,
    faltantes,
    comprobaciones,
    comprobadas: () => comprobadas,
    pasar: (ms: number) => {
      ahora = new Date(ahora.getTime() + ms);
    },
  };
}

describe("aviso de Windows: una sola vez por alerta", () => {
  it("avisa de lo nuevo, no repite y respeta el intervalo", async () => {
    const t = await preparar();
    const primeras = await t.alertas.revisar();
    expect(primeras).toBeGreaterThan(0);
    const tras = t.avisos.length;
    expect(tras).toBeGreaterThan(0);
    if (primeras > MAXIMO_AVISOS_SUELTOS) expect(tras).toBe(1);

    // Dentro del minuto ni siquiera mira; después, nada nuevo.
    expect(await t.alertas.revisar()).toBe(0);
    t.pasar(2 * MINUTO);
    expect(await t.alertas.revisar()).toBe(0);
    expect(t.avisos).toHaveLength(tras);
  });

  it("solo avisa de críticas y de atención, nunca de las informativas", async () => {
    const t = await preparar();
    await t.alertas.revisar();
    const { alertas } = { alertas: (await t.alertas.resumen()).alertas };
    const claves = await t.almacen.leer((tx) => tx.avisos.enviados());
    expect(claves.size).toBe(alertas.filter((a) => a.gravedad !== "info").length);
    for (const alerta of alertas.filter((a) => a.gravedad === "info")) {
      expect(claves.has(alerta.clave)).toBe(false);
    }
  });

  it("una credencial faltante avisa una vez, se resuelve y vuelve a avisar al reaparecer", async () => {
    const t = await preparar();
    await t.alertas.revisar(); // línea base
    const base = t.avisos.length;

    t.faltantes.youtube = ["YOUTUBE_CLIENT_ID"];
    t.pasar(2 * MINUTO);
    await t.alertas.revisar();
    expect(t.avisos).toHaveLength(base + 1);
    expect(t.avisos.at(-1)?.titulo).toBe("Falta una credencial: YouTube");
    expect(t.avisos.at(-1)?.texto).toContain("YOUTUBE_CLIENT_ID");

    t.pasar(2 * MINUTO);
    await t.alertas.revisar();
    expect(t.avisos).toHaveLength(base + 1);

    t.faltantes.youtube = [];
    t.pasar(2 * MINUTO);
    await t.alertas.revisar();
    expect(await t.almacen.leer((tx) => tx.avisos.enviados())).not.toContain(
      "credencial::youtube:faltante",
    );

    t.faltantes.youtube = ["YOUTUBE_CLIENT_ID"];
    t.pasar(2 * MINUTO);
    await t.alertas.revisar();
    expect(t.avisos).toHaveLength(base + 2);
  });

  it("una credencial vencida sale de la comprobación en la plataforma, que se repite como mucho cada hora", async () => {
    const t = await preparar();
    t.comprobaciones.facebook = { ok: false, mensaje: "La cuenta necesita reconectarse." };
    await t.alertas.revisar();
    const alerta = (await t.alertas.resumen()).alertas.find(
      (a) => a.codigo === "credencial" && a.red === "facebook",
    );
    expect(alerta?.detalle).toMatch(/reconect/);
    expect(alerta?.clave).toBe("credencial::facebook:reconectar");
    const llamadas = t.comprobadas();
    t.pasar(5 * MINUTO);
    await t.alertas.revisar();
    expect(t.comprobadas()).toBe(llamadas);
    t.pasar(61 * MINUTO);
    await t.alertas.revisar();
    expect(t.comprobadas()).toBeGreaterThan(llamadas);
  });

  it("sin permiso de métricas se alerta como atención por red", async () => {
    const t = await preparar();
    await t.almacen.transaccion((tx) =>
      tx.metricas.guardarEstado({
        episodioId: "ep01-animal-1",
        red: "youtube",
        estado: "sin_permiso",
        mensaje: "Sin permiso para leer métricas.",
        intentadoEn: AHORA.toISOString(),
      }),
    );
    const alerta = (await t.alertas.resumen()).alertas.find(
      (a) => a.codigo === "credencial" && a.red === "youtube",
    );
    expect(alerta).toMatchObject({
      gravedad: "atencion",
      clave: "credencial::youtube:sin_permiso",
    });
  });

  it("sin notificador no avisa ni falla", async () => {
    const t = await preparar({ notificador: null, modo: "desactivada" });
    expect(await t.alertas.revisar()).toBe(0);
    expect(await t.almacen.leer((tx) => tx.avisos.enviados())).toEqual(new Set());
  });

  it("si el aviso falla, la alerta queda marcada, el error sale sin rutas y no se insiste", async () => {
    const errores: string[] = [];
    const t = await preparar({
      notificador: {
        avisar: async () => {
          throw new Error("Falló en C:\\Users\\demo\\x");
        },
      },
      avisar: (mensaje) => errores.push(mensaje),
    });
    expect(await t.alertas.revisar()).toBeGreaterThan(0);
    expect(errores.length).toBeGreaterThan(0);
    expect(errores.join(" ")).not.toContain("demo");
    expect((await t.almacen.leer((tx) => tx.avisos.enviados())).size).toBeGreaterThan(0);
    const fallos = errores.length;
    t.pasar(2 * MINUTO);
    expect(await t.alertas.revisar()).toBe(0);
    expect(errores).toHaveLength(fallos);
  });
});

describe("notificador de Windows", () => {
  it("lanza powershell con argumentos fijos y el texto solo por la entrada estándar", async () => {
    const ejecuciones: Ejecucion[] = [];
    const notificador = crearNotificadorWindows({
      entorno: { SystemRoot: "C:\\Windows" },
      ejecutar: async (e) => void ejecuciones.push(e),
    });
    const peligroso = `"; Remove-Item C:\\ -Recurse; $(calc) ' <toast> 🦁`;
    await notificador.avisar({ titulo: "Título", texto: peligroso });

    expect(ejecuciones).toHaveLength(1);
    const [ejecucion] = ejecuciones as [Ejecucion];
    // Ruta absoluta (no depende del PATH).
    expect(ejecucion.archivo).toBe(
      "C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
    );
    expect(rutaPowerShell({ windir: "D:\\Win" })).toBe(
      "D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe",
    );
    expect(rutaPowerShell({})).toMatch(/^C:\\Windows\\System32\\.*powershell\.exe$/);
    expect(ejecucion.argumentos.slice(0, 5)).toEqual([
      "-NoProfile",
      "-NonInteractive",
      "-ExecutionPolicy",
      "Bypass",
      "-EncodedCommand",
    ]);
    const guion = Buffer.from(ejecucion.argumentos[5] as string, "base64").toString("utf16le");
    expect(guion).toBe(GUION_AVISO);
    // Nada del texto viaja en la línea de comandos ni en el guion.
    for (const parte of [...ejecucion.argumentos, guion]) {
      expect(parte).not.toContain("Remove-Item");
      expect(parte).not.toContain("calc");
    }
    const datos = JSON.parse(Buffer.from(ejecucion.entrada, "base64").toString("utf8"));
    expect(datos.titulo).toBe("Título");
    expect(datos.texto).toContain("Remove-Item");
    expect(datos.texto).toContain("🦁");
  });

  it("el texto sale sin secretos ni rutas y recortado", () => {
    const limpio = limpiarAviso(
      {
        titulo: "T".repeat(100),
        texto: `Falló con zk_secreto_largo_123 en C:\\Users\\demo\\video.mp4 ${"x".repeat(400)}`,
      },
      { ZERNIO_API_KEY: "zk_secreto_largo_123" },
    );
    expect(limpio.titulo).toHaveLength(60);
    expect(limpio.texto).not.toContain("zk_secreto_largo_123");
    expect(limpio.texto).not.toContain("demo");
    expect(limpio.texto).toContain("***");
    expect(limpio.texto).toContain("[ruta]");
    expect(limpio.texto.length).toBeLessThanOrEqual(200);
  });
});
