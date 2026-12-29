import { describe, expect, it } from "vitest";
import {
  AVISO_INCIERTO,
  aplicarResultado,
  aprobacionVigente,
  aprobar,
  editar,
  enPlataforma,
  estadoEpisodio,
  estadoVisible,
  fechaEfectiva,
  marcar,
  motivoNoEliminable,
  type Resultado,
  redesEnPlataforma,
  restablecer,
} from "../../src/compartido/estados.ts";
import { claveIdempotencia, REDES, type Red } from "../../src/compartido/redes.ts";
import {
  type CodigoError,
  type Episodio,
  ErrorDominio,
  type EstadoRed,
  type EstadoTrabajo,
  type Publicacion,
} from "../../src/compartido/tipos.ts";
import {
  AHORA,
  type CambiosEpisodio,
  conAprobacion,
  crearEpisodio,
  crearPublicacion,
  fechaRelativa,
  SHA_VIDEO,
} from "../apoyo/fabricas.ts";

const HUELLA = "f".repeat(64);
const ESTADOS: EstadoRed[] = ["borrador", "aprobado", "programado", "publicado", "error"];

function bien(resultado: Resultado): Episodio {
  if (resultado instanceof ErrorDominio) throw resultado;
  return resultado;
}

function codigo(resultado: Resultado): CodigoError | "ok" {
  return resultado instanceof ErrorDominio ? resultado.codigo : "ok";
}

const aprobado = (cambios: CambiosEpisodio = {}) =>
  crearEpisodio({ aprobacion: conAprobacion(HUELLA), todas: { estado: "aprobado" }, ...cambios });

const trabajo = (estado: EstadoTrabajo, red: Red = "youtube") => [{ red, estado }];

const ejecutar = {
  editar: (episodio: Episodio, trabajos = trabajo("exito")) =>
    editar(episodio, { version: 1, madeForKids: false }, { trabajosAbiertos: trabajos }),
  aprobar: (episodio: Episodio, trabajos = trabajo("exito")) =>
    aprobar(
      episodio,
      { version: 1, huella: HUELLA, textoDelSi: "Sí", por: "local" },
      {
        trabajosAbiertos: trabajos,
        huellaActual: HUELLA,
        videoExiste: true,
        portadaExiste: true,
        sha256Video: SHA_VIDEO,
        ahora: AHORA,
      },
    ),
  programado: (episodio: Episodio, trabajos = trabajo("exito")) =>
    marcar(
      episodio,
      { red: "youtube", estado: "programado" },
      { trabajosAbiertos: trabajos, huellaActual: HUELLA },
    ),
  publicado: (episodio: Episodio, trabajos = trabajo("exito")) =>
    marcar(
      episodio,
      { red: "youtube", estado: "publicado", url: "https://ejemplo.invalid/v" },
      { trabajosAbiertos: trabajos, huellaActual: HUELLA },
    ),
  restablecer: (episodio: Episodio, trabajos = trabajo("exito")) =>
    restablecer(
      episodio,
      { red: "youtube", confirmado: true },
      { trabajosAbiertos: trabajos, huellaActual: HUELLA },
    ),
};
type Accion = keyof typeof ejecutar;
const ACCIONES = Object.keys(ejecutar) as Accion[];

describe("matriz acción × estado de la red", () => {
  const ok = "ok";
  const no = "bloqueado";
  // Orden de columnas: borrador, aprobado, programado, publicado, error.
  const esperado: Record<Accion, (CodigoError | "ok")[]> = {
    editar: [ok, ok, no, no, no],
    aprobar: [ok, ok, no, no, no],
    programado: [ok, ok, ok, ok, ok],
    publicado: [ok, ok, ok, ok, ok],
    restablecer: [ok, ok, ok, ok, ok],
  };

  it.each(
    ACCIONES.flatMap((accion) =>
      ESTADOS.map((estado, i) => [accion, estado, esperado[accion][i]] as const),
    ),
  )("%s con youtube en %s → %s", (accion, estado, resultado) => {
    const episodio = aprobado({ redes: { youtube: { estado } } });
    const salida = ejecutar[accion](episodio);
    expect(codigo(salida)).toBe(resultado);
    expect(episodio.redes.youtube.estado).toBe(estado);
  });

  const porTrabajo: Record<EstadoTrabajo, (CodigoError | "ok")[]> = {
    // Orden de columnas: editar, aprobar, programado, publicado, restablecer.
    pendiente: [no, no, no, no, no],
    en_curso: [no, no, no, no, no],
    incierto: [no, no, ok, ok, ok],
    exito: [ok, ok, ok, ok, ok],
    fallido: [ok, ok, ok, ok, ok],
    descartado: [ok, ok, ok, ok, ok],
  };

  it.each(
    (Object.keys(porTrabajo) as EstadoTrabajo[]).flatMap((estado) =>
      ACCIONES.map((accion, i) => [accion, estado, porTrabajo[estado][i]] as const),
    ),
  )("%s con un trabajo %s → %s", (accion, estado, resultado) => {
    expect(codigo(ejecutar[accion](aprobado(), trabajo(estado)))).toBe(resultado);
  });

  it("un idRemoto basta para estar en plataforma y bloquear", () => {
    const episodio = aprobado({ redes: { tiktok: { idRemoto: "abc" } } });
    expect(redesEnPlataforma(episodio)).toEqual(["tiktok"]);
    expect(codigo(ejecutar.editar(episodio))).toBe("bloqueado");
    expect(codigo(ejecutar.aprobar(episodio))).toBe("bloqueado");
  });

  it.each(ESTADOS)("enPlataforma con %s", (estado) => {
    expect(enPlataforma(crearPublicacion("youtube", { estado }))).toBe(
      estado === "programado" || estado === "publicado" || estado === "error",
    );
  });
});

describe("editar", () => {
  const sin = { trabajosAbiertos: [] };

  it("invalida la aprobación y devuelve todas las redes a borrador", () => {
    const episodio = aprobado({ redes: { facebook: { ultimoError: "antes" } } });
    const nuevo = bien(
      editar(episodio, { version: 1, redes: { tiktok: { texto: "Nuevo" } } }, sin),
    );
    expect(nuevo.aprobacion).toBeNull();
    expect(REDES.map((red) => nuevo.redes[red].estado)).toEqual(Array(4).fill("borrador"));
    expect(nuevo.redes.facebook.ultimoError).toBeNull();
    expect(nuevo.redes.tiktok.texto).toBe("Nuevo");
    expect(nuevo.version).toBe(1);
    expect(episodio.redes.tiktok.texto).not.toBe("Nuevo");
  });

  it("sin cambios reales no invalida: devuelve el mismo objeto", () => {
    const episodio = aprobado({ redes: { youtube: { texto: "uno\ndos" } } });
    const igual = editar(
      episodio,
      {
        version: 1,
        fechaHora: episodio.fechaHora,
        madeForKids: true,
        aiDisclosure: true,
        video: episodio.video,
        videoSha256: episodio.videoSha256,
        portada: episodio.portada,
        redes: {
          youtube: {
            titulo: episodio.redes.youtube.titulo,
            texto: "uno\r\ndos",
            hashtags: [...episodio.redes.youtube.hashtags],
            fechaHora: null,
          },
          tiktok: {},
        },
      },
      sin,
    );
    expect(igual).toBe(episodio);
  });

  it.each<[string, Partial<Parameters<typeof editar>[1]>]>([
    ["fechaHora", { fechaHora: fechaRelativa(9) }],
    ["aiDisclosure", { aiDisclosure: false }],
    ["portada", { portada: null }],
    ["título", { redes: { youtube: { titulo: "Otro" } } }],
    ["hashtags", { redes: { instagram: { hashtags: ["#otro"] } } }],
    ["fecha por red", { redes: { facebook: { fechaHora: fechaRelativa(9) } } }],
  ])("cambiar %s invalida", (_nombre, cambios) => {
    expect(bien(editar(aprobado(), { version: 1, ...cambios }, sin)).aprobacion).toBeNull();
  });

  it("convierte CRLF a LF sin normalizar Unicode", () => {
    const nuevo = bien(
      editar(aprobado(), { version: 1, redes: { tiktok: { texto: "ñ\r\nfin" } } }, sin),
    );
    expect(nuevo.redes.tiktok.texto).toBe("ñ\nfin");
  });

  it("al cambiar el video recalcula las claves de idempotencia", () => {
    const sha = "c".repeat(64);
    const video = "projects/prueba/out/prueba-v2.mp4";
    expect(codigo(editar(aprobado(), { version: 1, video }, sin))).toBe("datos_invalidos");
    const nuevo = bien(editar(aprobado(), { version: 1, video, videoSha256: sha }, sin));
    expect(nuevo.video).toBe(video);
    for (const red of REDES) {
      expect(nuevo.redes[red].idempotencyKey).toBe(`ep01-${red}-${"c".repeat(12)}`);
    }
    expect(claveIdempotencia(7, "tiktok", sha)).toBe("ep07-tiktok-cccccccccccc");
  });

  it("conserva las claves importadas mientras no cambie el video", () => {
    const episodio = aprobado({ todas: { estado: "aprobado", idempotencyKey: "de-v1" } });
    const nuevo = bien(editar(episodio, { version: 1, madeForKids: false }, sin));
    expect(nuevo.redes.youtube.idempotencyKey).toBe("de-v1");
  });

  it("rechaza versión antigua, título ajeno, fechas y Unicode rotos", () => {
    expect(codigo(editar(aprobado(), { version: 2 }, sin))).toBe("version_obsoleta");
    for (const cambios of [
      { redes: { tiktok: { titulo: "no" } } },
      { redes: { tiktok: { texto: "\ud800" } } },
      { redes: { tiktok: { fechaHora: "2030-02-30T10:00:00-06:00" } } },
      { fechaHora: "ayer" },
    ]) {
      expect(codigo(editar(aprobado(), { version: 1, ...cambios }, sin))).toBe("datos_invalidos");
    }
  });
});

describe("aprobar", () => {
  const accion = { version: 1, huella: HUELLA, textoDelSi: "Sí, publica", por: "local" };
  const contexto = {
    trabajosAbiertos: [],
    huellaActual: HUELLA,
    videoExiste: true,
    portadaExiste: true,
    sha256Video: SHA_VIDEO,
    ahora: AHORA,
  };

  it("aprueba las cuatro redes y guarda quién, cuándo y con qué huella", () => {
    const nuevo = bien(aprobar(crearEpisodio(), accion, contexto));
    expect(nuevo.aprobacion).toEqual({
      por: "local",
      fecha: AHORA.toISOString(),
      huella: HUELLA,
      textoDelSi: "Sí, publica",
    });
    expect(estadoEpisodio(nuevo)).toBe("aprobado");
    expect(aprobacionVigente(nuevo, HUELLA)).toBe(true);
    expect(aprobacionVigente(nuevo, "0".repeat(64))).toBe(false);
    expect(aprobacionVigente(crearEpisodio(), HUELLA)).toBe(false);
  });

  it.each<[string, Partial<typeof accion>, Partial<typeof contexto>, CodigoError]>([
    ["versión antigua", { version: 2 }, {}, "version_obsoleta"],
    ["sin video", {}, { videoExiste: false }, "aprobacion_invalida"],
    ["sin portada", {}, { portadaExiste: false }, "aprobacion_invalida"],
    ["video cambiado", {}, { sha256Video: "c".repeat(64) }, "aprobacion_invalida"],
    ["huella distinta", { huella: "0".repeat(64) }, {}, "aprobacion_invalida"],
    ["sin texto del sí", { textoDelSi: "  " }, {}, "datos_invalidos"],
  ])("rechaza: %s", (_nombre, cambiosAccion, cambiosContexto, esperado) => {
    const salida = aprobar(
      crearEpisodio(),
      { ...accion, ...cambiosAccion },
      { ...contexto, ...cambiosContexto },
    );
    expect(codigo(salida)).toBe(esperado);
  });

  it("rechaza si hay errores de validación, pero no por avisos", () => {
    const roto = crearEpisodio({ redes: { tiktok: { texto: "" } } });
    expect(codigo(aprobar(roto, accion, contexto))).toBe("datos_invalidos");
    expect(codigo(aprobar(crearEpisodio({ madeForKids: false }), accion, contexto))).toBe("ok");
  });

  it("un episodio sin portada no exige el archivo", () => {
    const salida = aprobar(crearEpisodio({ portada: null }), accion, {
      ...contexto,
      portadaExiste: false,
    });
    expect(codigo(salida)).toBe("ok");
  });
});

describe("marcar", () => {
  const contexto = { trabajosAbiertos: [], huellaActual: HUELLA };

  it("exige aprobación presente, y vigente si aún no se subió", () => {
    const sin = crearEpisodio({ todas: { estado: "programado" } });
    const accion = { red: "youtube", estado: "programado" } as const;
    expect(codigo(marcar(sin, accion, contexto))).toBe("aprobacion_invalida");
    const caducada = { ...contexto, huellaActual: "0".repeat(64) };
    expect(codigo(marcar(aprobado(), accion, caducada))).toBe("aprobacion_invalida");
    const yaSubida = aprobado({ redes: { youtube: { estado: "programado" } } });
    expect(codigo(marcar(yaSubida, accion, caducada))).toBe("ok");
  });

  it("publicado rechaza una URL que no es http(s)", () => {
    for (const url of ["ftp://x", "javascript:alert(1)", "ejemplo.com"]) {
      const salida = marcar(aprobado(), { red: "tiktok", estado: "publicado", url }, contexto);
      expect(codigo(salida)).toBe("datos_invalidos");
    }
  });

  it("publicado sin URL es válido: conserva la previa o queda en null", () => {
    for (const url of [undefined, "", "   "]) {
      const sinUrl = bien(
        marcar(aprobado(), { red: "tiktok", estado: "publicado", url }, contexto),
      );
      expect(sinUrl.redes.tiktok).toMatchObject({ estado: "publicado", url: null });
    }
    const previa = "https://ejemplo.invalid/previa";
    const conUrl = aprobado({ redes: { tiktok: { url: previa } } });
    const salida = bien(marcar(conUrl, { red: "tiktok", estado: "publicado" }, contexto));
    expect(salida.redes.tiktok).toMatchObject({ estado: "publicado", url: previa });
  });

  it("cambia solo la red indicada", () => {
    const episodio = aprobado();
    const url = "https://ejemplo.invalid/v";
    const nuevo = bien(marcar(episodio, { red: "tiktok", estado: "publicado", url }, contexto));
    expect(nuevo.redes.tiktok).toMatchObject({ estado: "publicado", url });
    for (const red of ["youtube", "instagram", "facebook"] as const) {
      expect(nuevo.redes[red]).toBe(episodio.redes[red]);
    }
    expect(nuevo.aprobacion).toEqual(episodio.aprobacion);
  });

  it("una subida de otra red no impide marcar", () => {
    const salida = marcar(
      aprobado(),
      { red: "tiktok", estado: "programado" },
      { ...contexto, trabajosAbiertos: trabajo("en_curso", "youtube") },
    );
    expect(codigo(salida)).toBe("ok");
  });
});

describe("restablecer", () => {
  const sucia: Partial<Publicacion> = {
    estado: "error",
    idRemoto: "1",
    url: "https://ejemplo.invalid/v",
    ultimoError: "x",
    nota: "y",
    ciclo: 2,
  };
  const accion = { red: "facebook", confirmado: true } as const;

  it("limpia la red, sube el ciclo y vuelve a aprobado si la aprobación vale", () => {
    const episodio = aprobado({ redes: { facebook: sucia } });
    const nuevo = bien(
      restablecer(episodio, accion, { trabajosAbiertos: [], huellaActual: HUELLA }),
    );
    expect(nuevo.redes.facebook).toMatchObject({
      estado: "aprobado",
      idRemoto: null,
      url: null,
      ultimoError: null,
      nota: null,
      ciclo: 3,
      idempotencyKey: episodio.redes.facebook.idempotencyKey,
    });
    expect(nuevo.redes.youtube).toBe(episodio.redes.youtube);
  });

  it("vuelve a borrador si la aprobación caducó", () => {
    const salida = restablecer(aprobado({ redes: { facebook: sucia } }), accion, {
      trabajosAbiertos: [],
      huellaActual: null,
    });
    expect(bien(salida).redes.facebook.estado).toBe("borrador");
  });

  it("exige confirmación", () => {
    const salida = restablecer(
      aprobado(),
      { red: "facebook", confirmado: false },
      { trabajosAbiertos: [], huellaActual: HUELLA },
    );
    expect(codigo(salida)).toBe("datos_invalidos");
  });
});

describe("resultado del trabajador", () => {
  it("éxito copia estado, id, url y nota", () => {
    const nuevo = aplicarResultado(aprobado(), "youtube", {
      tipo: "exito",
      estado: "programado",
      idRemoto: "v1",
      url: null,
      nota: "Portada a mano",
    });
    expect(nuevo.redes.youtube).toMatchObject({
      estado: "programado",
      idRemoto: "v1",
      nota: "Portada a mano",
    });
    expect(nuevo.redes.tiktok.estado).toBe("aprobado");
  });

  it("fallo seguro deja la red aprobada con el error", () => {
    const nuevo = aplicarResultado(aprobado(), "youtube", { tipo: "fallido", mensaje: "No." });
    expect(nuevo.redes.youtube).toMatchObject({ estado: "aprobado", ultimoError: "No." });
  });

  it("incierto pasa a error, guarda el id y pide revisar", () => {
    const nuevo = aplicarResultado(aprobado(), "facebook", {
      tipo: "incierto",
      mensaje: "Se cortó.",
      idRemoto: "99",
    });
    expect(nuevo.redes.facebook).toMatchObject({
      estado: "error",
      idRemoto: "99",
      ultimoError: `Se cortó. ${AVISO_INCIERTO}`,
    });
    expect(estadoEpisodio(nuevo)).toBe("error");
  });
});

describe("estadoEpisodio", () => {
  it.each<[EstadoRed[], EstadoRed]>([
    [["publicado", "publicado", "publicado", "publicado"], "publicado"],
    [["publicado", "programado", "publicado", "publicado"], "programado"],
    [["publicado", "programado", "aprobado", "publicado"], "aprobado"],
    [["publicado", "programado", "aprobado", "borrador"], "borrador"],
    [["borrador", "error", "publicado", "publicado"], "error"],
  ])("%j → %s", (estados, esperado) => {
    const redes = Object.fromEntries(REDES.map((red, i) => [red, { estado: estados[i] }]));
    expect(estadoEpisodio(crearEpisodio({ redes }))).toBe(esperado);
  });
});

describe("estadoVisible", () => {
  const futura = fechaRelativa(3);
  const pasada = fechaRelativa(-3);

  it.each<[Red, Partial<Publicacion>, string, EstadoTrabajo | null, string]>([
    ["youtube", { estado: "aprobado" }, futura, "pendiente", "subiendo"],
    ["youtube", { estado: "error" }, futura, "en_curso", "subiendo"],
    ["youtube", { estado: "error" }, futura, null, "revisar"],
    ["youtube", { estado: "aprobado" }, futura, "incierto", "revisar"],
    ["youtube", { estado: "programado" }, pasada, null, "por_confirmar"],
    ["youtube", { estado: "programado" }, futura, null, "programado"],
    ["tiktok", { estado: "aprobado", idRemoto: "1", ultimoError: "x" }, pasada, null, "en_buzon"],
    ["youtube", { estado: "aprobado", idRemoto: "1" }, futura, null, "aprobado"],
    ["youtube", { estado: "aprobado", ultimoError: "x" }, pasada, "fallido", "fallo"],
    ["youtube", { estado: "aprobado" }, pasada, null, "vencido"],
    ["youtube", { estado: "borrador" }, pasada, null, "vencido"],
    ["youtube", { estado: "borrador" }, futura, null, "borrador"],
    ["youtube", { estado: "publicado" }, pasada, null, "publicado"],
  ])("%s %j (%s, trabajo %s) → %s", (red, cambios, fecha, estado, esperado) => {
    const trabajos = estado ? [{ red, estado }] : [];
    expect(
      estadoVisible(crearPublicacion(red, cambios), {
        fechaEfectiva: fecha,
        trabajos,
        ahora: AHORA,
      }),
    ).toBe(esperado);
  });

  it("ignora los trabajos de otras redes", () => {
    const visible = estadoVisible(crearPublicacion("youtube"), {
      fechaEfectiva: futura,
      trabajos: trabajo("en_curso", "tiktok"),
      ahora: AHORA,
    });
    expect(visible).toBe("borrador");
  });

  it("la fecha por red sustituye a la del episodio", () => {
    const episodio = crearEpisodio({ redes: { tiktok: { fechaHora: pasada } } });
    expect(fechaEfectiva(episodio, "tiktok")).toBe(pasada);
    expect(fechaEfectiva(episodio, "youtube")).toBe(episodio.fechaHora);
  });
});

describe("motivoNoEliminable", () => {
  const trabajo = (estado: "pendiente" | "en_curso" | "incierto") => [
    { red: "youtube" as const, estado },
  ];

  it("permite borrador y aprobado sin idRemoto ni trabajos abiertos", () => {
    for (const estado of ["borrador", "aprobado"] as const) {
      const episodio = crearEpisodio({ redes: { youtube: { estado }, tiktok: { estado } } });
      expect(motivoNoEliminable(episodio, [])).toBeNull();
    }
  });

  it("bloquea lo que ya está en alguna red", () => {
    const enRed = [
      { estado: "programado" },
      { estado: "publicado" },
      { estado: "error" },
      { estado: "aprobado", idRemoto: "abc" },
    ] as const;
    for (const facebook of enRed) {
      const episodio = crearEpisodio({ redes: { facebook } });
      expect(motivoNoEliminable(episodio, [])).toMatch(/ya está en alguna red/);
    }
  });

  it("bloquea con trabajos pendientes, en curso o inciertos", () => {
    for (const estado of ["pendiente", "en_curso", "incierto"] as const) {
      expect(motivoNoEliminable(crearEpisodio(), trabajo(estado))).toMatch(/subida en curso/);
    }
  });
});
