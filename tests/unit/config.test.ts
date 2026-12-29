import path from "node:path";
import { describe, expect, it } from "vitest";
import { cargarConfig, ErrorConfig } from "../../src/server/config.ts";
import { ocultar } from "../../src/server/seguridad/ocultar.ts";

const RAIZ = path.resolve("/repos/video-publisher-v2");
const CLAVE = "clave-larga-de-prueba";
const LAN = {
  VP_HOST: "0.0.0.0",
  VP_ACCESO_CLAVE: CLAVE,
  VP_HOSTS_PERMITIDOS: "192.168.1.5:8790, pc.local:8790",
};

describe("cargarConfig", () => {
  it("usa los valores por defecto", () => {
    expect(cargarConfig({}, RAIZ)).toEqual({
      raizContenido: path.resolve(RAIZ, "../content-creator"),
      rutaDatos: path.resolve(RAIZ, "data"),
      puerto: 8790,
      host: "127.0.0.1",
      claveAcceso: null,
      hostsPermitidos: [],
      publicacion: "desactivada",
      guionSimulador: null,
      avisosWindows: false,
      horasComentario: 24,
      diasListoSinProgramar: 5,
    });
  });

  it("VP_AVISOS_WINDOWS es opt-in y solo admite 0 o 1; los plazos deben ser positivos", () => {
    expect(cargarConfig({ VP_AVISOS_WINDOWS: "1" }, RAIZ).avisosWindows).toBe(true);
    expect(cargarConfig({ VP_AVISOS_WINDOWS: "0" }, RAIZ).avisosWindows).toBe(false);
    expect(() => cargarConfig({ VP_AVISOS_WINDOWS: "si" }, RAIZ)).toThrow(/VP_AVISOS_WINDOWS/);
    expect(cargarConfig({ VP_COMENTARIOS_HORAS: "48", VP_LISTO_DIAS: "3" }, RAIZ)).toMatchObject({
      horasComentario: 48,
      diasListoSinProgramar: 3,
    });
    expect(() => cargarConfig({ VP_COMENTARIOS_HORAS: "0" }, RAIZ)).toThrow(/VP_COMENTARIOS_HORAS/);
  });

  it("trata las variables vacías como no definidas", () => {
    const config = cargarConfig(
      { CONTENT_CREATOR_ROOT: "", VP_PUERTO: "  ", VP_PUBLICACION: "" },
      RAIZ,
    );
    expect(config).toEqual(cargarConfig({}, RAIZ));
  });

  it("calcula la raíz del repositorio si no se indica", () => {
    expect(path.basename(cargarConfig({}).rutaDatos)).toBe("data");
  });

  it("admite LAN con clave y hosts", () => {
    expect(cargarConfig(LAN, RAIZ)).toMatchObject({
      host: "0.0.0.0",
      claveAcceso: CLAVE,
      hostsPermitidos: ["192.168.1.5:8790", "pc.local:8790"],
    });
  });

  it.each<[string, Record<string, string>, string]>([
    ["LAN sin clave", { ...LAN, VP_ACCESO_CLAVE: "" }, "VP_ACCESO_CLAVE"],
    ["LAN sin hosts", { ...LAN, VP_HOSTS_PERMITIDOS: "" }, "VP_HOSTS_PERMITIDOS"],
    ["clave corta", { VP_ACCESO_CLAVE: "11chars-abc" }, "VP_ACCESO_CLAVE"],
    ["puerto no numérico", { VP_PUERTO: "abc" }, "VP_PUERTO"],
    ["puerto fuera de rango", { VP_PUERTO: "70000" }, "VP_PUERTO"],
    ["host sin puerto", { VP_HOSTS_PERMITIDOS: "pc.local" }, "VP_HOSTS_PERMITIDOS"],
    ["publicación desconocida", { VP_PUBLICACION: "si" }, "VP_PUBLICACION"],
    [
      "guion mal formado",
      { VP_PUBLICACION: "simulador", VP_SIMULADOR_GUION: "{" },
      "VP_SIMULADOR_GUION",
    ],
    ["guion fuera del simulador", { VP_SIMULADOR_GUION: "{}" }, "VP_SIMULADOR_GUION"],
  ])("falla: %s", (_nombre, env, variable) => {
    expect(() => cargarConfig(env, RAIZ)).toThrow(ErrorConfig);
    expect(() => cargarConfig(env, RAIZ)).toThrow(variable);
  });

  it("el error no repite la clave", () => {
    expect.assertions(1);
    try {
      cargarConfig({ VP_ACCESO_CLAVE: "secretito" }, RAIZ);
    } catch (error) {
      expect((error as Error).message).not.toContain("secretito");
    }
  });

  it("conserva la clave tal cual, con sus espacios, y `ocultar` la encuentra", () => {
    const clave = "  clave con espacios  ";
    const entorno = { VP_ACCESO_CLAVE: clave, VP_PUERTO: " 8801 " };
    const config = cargarConfig(entorno, RAIZ);
    expect(config.claveAcceso).toBe(clave);
    expect(config.puerto).toBe(8801);
    expect(ocultar(`entró «${config.claveAcceso}»`, entorno)).toBe("entró «***»");
  });

  it("una clave solo de espacios cuenta como no definida", () => {
    expect(cargarConfig({ VP_ACCESO_CLAVE: " ".repeat(14) }, RAIZ).claveAcceso).toBeNull();
  });

  it("lee el guion del simulador", () => {
    const config = cargarConfig(
      { VP_PUBLICACION: "simulador", VP_SIMULADOR_GUION: '{"facebook":"incierto"}' },
      RAIZ,
    );
    expect(config.guionSimulador).toEqual({ facebook: "incierto" });
  });
});
