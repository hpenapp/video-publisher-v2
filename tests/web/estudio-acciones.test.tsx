import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { Trabajo } from "../../src/server/puertos/almacen.ts";
import { copiarTexto } from "../../src/web/estudio/copiar.ts";
import { crearEpisodio } from "../apoyo/fabricas.ts";
import {
  aprobado,
  borrador,
  enPlataforma,
  instalarServidorFalso,
  montar,
  vistaDe,
} from "./apoyo.tsx";

const ID = "ep01-prueba";
const RUTA = `/estudio/${ID}`;

const simulacionOk = {
  publicable: true,
  rechazos: [],
  omitidas: [],
  redes: {
    youtube: {
      red: "youtube",
      listo: true,
      programaEnPlataforma: true,
      payload: {},
      checks: [{ ok: true, texto: "Aprobación vigente" }],
      pendientesManuales: ["Poner la portada a mano"],
    },
    facebook: {
      red: "facebook",
      listo: true,
      programaEnPlataforma: true,
      payload: {},
      checks: [{ ok: true, texto: "Fecha elegible" }],
      pendientesManuales: [],
    },
  },
};

const trabajo = (red: "youtube" | "facebook"): Trabajo => ({
  id: `t-${red}`,
  peticionId: "p",
  peticionHash: "h",
  episodioId: ID,
  red,
  ciclo: 1,
  idempotencyKey: "k",
  huella: "a".repeat(64),
  inmediato: false,
  estado: "pendiente",
  puntoSinRetorno: false,
  idRemoto: null,
  bytesEnviados: 0,
  bytesTotal: 0,
  error: null,
  creadoEn: "2030-01-10T18:00:00Z",
  iniciadoEn: null,
  terminadoEn: null,
});

async function abrirEpisodio() {
  const pantalla = montar(RUTA);
  await screen.findByLabelText("Texto");
  return { ...pantalla, usuario: userEvent.setup() };
}

describe("Estudio: solo lectura", () => {
  it("con una red en plataforma los campos son readOnly (no disabled), seleccionables y explicados", async () => {
    instalarServidorFalso([enPlataforma()]);
    const { usuario } = await abrirEpisodio();
    const area = screen.getByLabelText("Texto");
    const titulo = screen.getByLabelText("Título");
    for (const campo of [area, titulo, screen.getByLabelText("Hashtags")]) {
      expect(campo).toHaveAttribute("readonly");
      expect(campo).not.toBeDisabled();
    }
    expect(screen.getByLabelText("Contenido para niños")).not.toBeDisabled();
    expect(screen.getByText(/YouTube ya está en la plataforma/)).toBeInTheDocument();
    expect(screen.getByText(/seleccionar y copiar/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Guardar" })).toBeNull();

    // Escribir no cambia nada.
    await usuario.type(area, "zzz");
    expect(area).toHaveValue("Los leones duermen mucho.");
  });

  it("con una subida sin confirmar no afirma que ya esté en la plataforma", async () => {
    const vista = enPlataforma();
    instalarServidorFalso([
      {
        ...vista,
        redes: { ...vista.redes, youtube: { ...vista.redes.youtube, estadoVisible: "revisar" } },
      },
    ]);
    await abrirEpisodio();
    expect(screen.getByText(/YouTube puede estar ya en la plataforma/)).toBeInTheDocument();
  });

  it("durante una subida pide esperar y no aconseja restablecer", async () => {
    const vista = enPlataforma();
    instalarServidorFalso([
      {
        ...vista,
        redes: { ...vista.redes, tiktok: { ...vista.redes.tiktok, estadoVisible: "subiendo" } },
      },
    ]);
    await abrirEpisodio();
    expect(screen.getByText(/espera a que termine/)).toBeInTheDocument();
    expect(screen.queryByText(/restablece esa red/)).toBeNull();
  });
});

describe("Estudio: diálogos", () => {
  it("Aprobar: foco inicial en «Cancelar» y casilla obligatoria; firma textoDelSi «sí»", async () => {
    const servidor = instalarServidorFalso([borrador()]);
    servidor.responder(`POST /api/episodios/${ID}/aprobar`, () => ({ cuerpo: aprobado() }));
    const { usuario } = await abrirEpisodio();
    await usuario.click(screen.getByRole("button", { name: "Aprobar" }));

    const dialogo = await screen.findByRole("alertdialog", { name: "Aprobar el episodio" });
    await waitFor(() =>
      expect(within(dialogo).getByRole("button", { name: "Cancelar" })).toHaveFocus(),
    );
    const confirmar = within(dialogo).getByRole("button", { name: "Aprobar" });
    expect(confirmar).toBeDisabled();
    await usuario.click(within(dialogo).getByLabelText("Revisé el video y los textos"));
    expect(confirmar).toBeEnabled();
    await usuario.click(confirmar);

    await waitFor(() => expect(servidor.de("POST", "/aprobar")).toHaveLength(1));
    const cuerpo = servidor.de("POST", "/aprobar")[0]?.cuerpo as Record<string, unknown>;
    expect(cuerpo).toEqual({ version: 1, huella: borrador().huellaActual, textoDelSi: "sí" });
  });

  it("doble clic en Aprobar envía una sola petición", async () => {
    const servidor = instalarServidorFalso([borrador()]);
    let liberar: () => void = () => {};
    const espera = new Promise<void>((resolver) => {
      liberar = resolver;
    });
    servidor.responder(`POST /api/episodios/${ID}/aprobar`, async () => {
      await espera;
      return { cuerpo: aprobado() };
    });
    const { usuario } = await abrirEpisodio();
    await usuario.click(screen.getByRole("button", { name: "Aprobar" }));
    const dialogo = await screen.findByRole("alertdialog", { name: "Aprobar el episodio" });
    await usuario.click(within(dialogo).getByLabelText("Revisé el video y los textos"));
    // Dos clics en el mismo instante, sin repintar entre ellos: solo la barrera síncrona los frena.
    const aprobar = within(dialogo).getByRole("button", { name: "Aprobar" });
    act(() => {
      aprobar.click();
      aprobar.click();
    });
    liberar();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(servidor.de("POST", "/aprobar")).toHaveLength(1);
  });

  it("Programar / Subir: foco en «Cancelar», ninguna red preseleccionada e Instagram aparte", async () => {
    const servidor = instalarServidorFalso([aprobado()]);
    servidor.responder(`POST /api/episodios/${ID}/simular`, () => ({ cuerpo: simulacionOk }));
    const { usuario } = await abrirEpisodio();
    await usuario.click(screen.getByRole("button", { name: "Programar / Subir" }));

    const dialogo = await screen.findByRole("alertdialog", { name: "Programar / Subir" });
    await waitFor(() =>
      expect(within(dialogo).getByRole("button", { name: "Cancelar" })).toHaveFocus(),
    );
    for (const casilla of within(dialogo).getAllByRole("checkbox"))
      expect(casilla).not.toBeChecked();
    expect(within(dialogo).getByRole("button", { name: "Elige una red" })).toBeDisabled();
    expect(servidor.de("POST", "/simular")).toHaveLength(0);

    // Instagram va aparte y es excluyente.
    await usuario.click(within(dialogo).getByLabelText("YouTube"));
    await within(dialogo).findByText("Aprobación vigente");
    await usuario.click(within(dialogo).getByLabelText(/Publicar ahora, en este momento/));
    expect(within(dialogo).getByLabelText("YouTube")).not.toBeChecked();
    expect(
      await within(dialogo).findByRole("button", {
        name: "Publicar ahora en Instagram (simulado)",
      }),
    ).toBeInTheDocument();
    expect(servidor.de("POST", "/simular").at(-1)?.cuerpo).toEqual({
      redes: ["instagram"],
      inmediato: true,
    });
  });

  it("con Zernio, Instagram se programa junto a las demás, sin «publicar ahora» aparte", async () => {
    const servidor = instalarServidorFalso([aprobado({}, ["instagram", "tiktok"])]);
    servidor.responder(`POST /api/episodios/${ID}/simular`, () => ({ cuerpo: simulacionOk }));
    const { usuario } = await abrirEpisodio();
    await usuario.click(screen.getByRole("button", { name: "Programar / Subir" }));
    const dialogo = await screen.findByRole("alertdialog", { name: "Programar / Subir" });

    expect(within(dialogo).queryByLabelText(/Publicar ahora, en este momento/)).toBeNull();
    await usuario.click(within(dialogo).getByLabelText("Instagram"));
    await usuario.click(within(dialogo).getByLabelText("TikTok"));
    expect(within(dialogo).getByLabelText("Instagram")).toBeChecked();
    expect(within(dialogo).getByLabelText("TikTok")).toBeChecked();
    expect(within(dialogo).getByText(/se programan en Zernio/)).toBeInTheDocument();
    await waitFor(() =>
      expect(servidor.de("POST", "/simular").at(-1)?.cuerpo).toEqual({
        redes: ["instagram", "tiktok"],
        inmediato: false,
      }),
    );
  });

  it("con Zernio la pestaña muestra la fecha de programación y el estado remoto", async () => {
    instalarServidorFalso([enPlataforma("instagram", ["instagram", "tiktok"])]);
    const { usuario } = await abrirEpisodio();
    await usuario.click(screen.getByRole("tab", { name: /Instagram/ }));
    expect(await screen.findByText(/Programado en Zernio para el/)).toBeInTheDocument();
    expect(screen.getByLabelText("Fecha de programación en Zernio (opcional)")).toBeInTheDocument();
  });

  it("la confirmación repite los nombres de las redes y explica qué se programa y qué queda a mano", async () => {
    const servidor = instalarServidorFalso([aprobado()]);
    servidor.responder(`POST /api/episodios/${ID}/simular`, () => ({ cuerpo: simulacionOk }));
    const { usuario } = await abrirEpisodio();
    await usuario.click(screen.getByRole("button", { name: "Programar / Subir" }));
    const dialogo = await screen.findByRole("alertdialog");
    await usuario.click(within(dialogo).getByLabelText("YouTube"));
    await usuario.click(within(dialogo).getByLabelText("Facebook"));
    expect(
      await within(dialogo).findByRole("button", { name: "Subir a YouTube y Facebook (simulado)" }),
    ).toBeEnabled();
    expect(within(dialogo).getAllByText(/Se programaría en la plataforma/).length).toBe(2);
    expect(within(dialogo).getByText("Poner la portada a mano")).toBeInTheDocument();
  });

  it("el botón no nombra la red que la comprobación descartó, pero la petición no cambia", async () => {
    const servidor = instalarServidorFalso([aprobado()]);
    servidor.responder(`POST /api/episodios/${ID}/simular`, () => ({
      cuerpo: { ...simulacionOk, rechazos: [{ red: "facebook", mensaje: "No saldrá." }] },
    }));
    servidor.responder(`POST /api/episodios/${ID}/publicar`, () => ({
      estado: 202,
      cuerpo: { trabajos: [trabajo("youtube")], omitidas: [] },
    }));
    const { usuario } = await abrirEpisodio();
    await usuario.click(screen.getByRole("button", { name: "Programar / Subir" }));
    const dialogo = await screen.findByRole("alertdialog");
    await usuario.click(within(dialogo).getByLabelText("YouTube"));
    await usuario.click(within(dialogo).getByLabelText("Facebook"));
    await usuario.click(
      await within(dialogo).findByRole("button", { name: "Subir a YouTube (simulado)" }),
    );
    await waitFor(() => expect(servidor.de("POST", "/publicar")).toHaveLength(1));
    expect(servidor.de("POST", "/publicar")[0]?.cuerpo).toMatchObject({
      redes: ["youtube", "facebook"],
    });
  });

  it("doble clic en publicar envía una sola petición, con una Idempotency-Key UUID", async () => {
    const servidor = instalarServidorFalso([aprobado()]);
    servidor.responder(`POST /api/episodios/${ID}/simular`, () => ({ cuerpo: simulacionOk }));
    let liberar: () => void = () => {};
    const espera = new Promise<void>((resolver) => {
      liberar = resolver;
    });
    servidor.responder(`POST /api/episodios/${ID}/publicar`, async () => {
      await espera;
      return { estado: 202, cuerpo: { trabajos: [trabajo("youtube")], omitidas: [] } };
    });
    const { usuario } = await abrirEpisodio();
    await usuario.click(screen.getByRole("button", { name: "Programar / Subir" }));
    const dialogo = await screen.findByRole("alertdialog");
    await usuario.click(within(dialogo).getByLabelText("YouTube"));
    const confirmar = await within(dialogo).findByRole("button", {
      name: "Subir a YouTube (simulado)",
    });
    await waitFor(() => expect(confirmar).toBeEnabled());

    await usuario.dblClick(confirmar);
    liberar();
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    const envios = servidor.de("POST", "/publicar");
    expect(envios).toHaveLength(1);
    expect(envios[0]?.cabeceras["Idempotency-Key"]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    expect(envios[0]?.cuerpo).toEqual({
      redes: ["youtube"],
      inmediato: false,
      huella: aprobado().huellaActual,
    });
  });

  describe("Programar / Subir: cada barrera del doble envío por separado", () => {
    async function prepararPendiente() {
      const servidor = instalarServidorFalso([aprobado()]);
      servidor.responder(`POST /api/episodios/${ID}/simular`, () => ({ cuerpo: simulacionOk }));
      let liberar: () => void = () => {};
      const espera = new Promise<void>((resolver) => {
        liberar = resolver;
      });
      servidor.responder(`POST /api/episodios/${ID}/publicar`, async () => {
        await espera;
        return { estado: 202, cuerpo: { trabajos: [trabajo("youtube")], omitidas: [] } };
      });
      const { usuario } = await abrirEpisodio();
      await usuario.click(screen.getByRole("button", { name: "Programar / Subir" }));
      const dialogo = await screen.findByRole("alertdialog");
      await usuario.click(within(dialogo).getByLabelText("YouTube"));
      const confirmar = await within(dialogo).findByRole("button", {
        name: "Subir a YouTube (simulado)",
      });
      await waitFor(() => expect(confirmar).toBeEnabled());
      return { servidor, dialogo, confirmar, usuario, liberar: () => liberar() };
    }

    it("barrera síncrona (ref): dos clics en el mismo instante, sin repintar, envían una sola petición", async () => {
      const { servidor, confirmar, liberar } = await prepararPendiente();
      act(() => {
        confirmar.click();
        confirmar.click();
      });
      liberar();
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(servidor.de("POST", "/publicar")).toHaveLength(1);
    });

    it("barrera visual (botón): mientras se envía queda deshabilitado y marcado como ocupado", async () => {
      const { servidor, dialogo, confirmar, usuario, liberar } = await prepararPendiente();
      await usuario.click(confirmar);
      await waitFor(() => expect(servidor.de("POST", "/publicar")).toHaveLength(1));
      const ocupado = within(dialogo).getByRole("button", { name: "Subir a YouTube (simulado)" });
      expect(ocupado).toBeDisabled();
      expect(ocupado).toHaveAttribute("aria-busy", "true");
      liberar();
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    });
  });

  it("un reintento tras un fallo de red conserva la misma Idempotency-Key", async () => {
    const servidor = instalarServidorFalso([aprobado()]);
    servidor.responder(`POST /api/episodios/${ID}/simular`, () => ({ cuerpo: simulacionOk }));
    let intentos = 0;
    servidor.responder(`POST /api/episodios/${ID}/publicar`, () => {
      intentos += 1;
      return intentos === 1
        ? {
            estado: 502,
            cuerpo: { error: { codigo: "interno", mensaje: "Se cortó la conexión." } },
          }
        : { estado: 202, cuerpo: { trabajos: [trabajo("youtube")], omitidas: [] } };
    });
    const { usuario } = await abrirEpisodio();
    await usuario.click(screen.getByRole("button", { name: "Programar / Subir" }));
    const dialogo = await screen.findByRole("alertdialog");
    await usuario.click(within(dialogo).getByLabelText("YouTube"));
    const confirmar = await within(dialogo).findByRole("button", {
      name: "Subir a YouTube (simulado)",
    });
    await waitFor(() => expect(confirmar).toBeEnabled());
    await usuario.click(confirmar);
    expect(await within(dialogo).findByText("Se cortó la conexión.")).toBeInTheDocument();
    await usuario.click(
      within(dialogo).getByRole("button", { name: "Subir a YouTube (simulado)" }),
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    const claves = servidor.de("POST", "/publicar").map((l) => l.cabeceras["Idempotency-Key"]);
    expect(claves).toHaveLength(2);
    expect(claves[0]).toBe(claves[1]);
  });

  it("Restablecer exige comprobar la plataforma y envía confirmado: true", async () => {
    const servidor = instalarServidorFalso([enPlataforma()]);
    servidor.responder(`POST /api/episodios/${ID}/redes/youtube/restablecer`, () => ({
      cuerpo: aprobado(),
    }));
    const { usuario } = await abrirEpisodio();
    await usuario.click(screen.getByRole("button", { name: "Más acciones" }));
    await usuario.click(await screen.findByRole("menuitem", { name: /Restablecer YouTube/ }));
    const dialogo = await screen.findByRole("alertdialog", { name: "Restablecer YouTube" });
    await waitFor(() =>
      expect(within(dialogo).getByRole("button", { name: "Cancelar" })).toHaveFocus(),
    );
    const confirmar = within(dialogo).getByRole("button", { name: "Restablecer" });
    expect(confirmar).toBeDisabled();
    await usuario.click(
      within(dialogo).getByLabelText("Comprobé en la plataforma que no quedó nada"),
    );
    await usuario.click(confirmar);
    await waitFor(() => expect(servidor.de("POST", "/restablecer")).toHaveLength(1));
    expect(servidor.de("POST", "/restablecer")[0]?.cuerpo).toEqual({ confirmado: true });
  });

  async function abrirMarcar(vista = aprobado()) {
    const servidor = instalarServidorFalso([vista]);
    servidor.responder(`POST /api/episodios/${ID}/redes/youtube/marcar`, () => ({
      cuerpo: aprobado(),
    }));
    const { usuario } = await abrirEpisodio();
    await usuario.click(screen.getByRole("button", { name: "Más acciones" }));
    await usuario.click(await screen.findByRole("menuitem", { name: /Marcar YouTube a mano/ }));
    const dialogo = await screen.findByRole("alertdialog", { name: "Marcar YouTube" });
    await waitFor(() =>
      expect(within(dialogo).getByRole("button", { name: "Cancelar" })).toHaveFocus(),
    );
    await usuario.click(within(dialogo).getByLabelText("Publicado"));
    return { servidor, usuario, dialogo };
  }

  it("Marcar como publicado deja el enlace opcional y no lo envía si está vacío", async () => {
    const { servidor, usuario, dialogo } = await abrirMarcar();
    expect(within(dialogo).getByLabelText("Enlace de la publicación (opcional)")).toHaveValue("");
    const confirmar = within(dialogo).getByRole("button", { name: "Marcar como publicado" });
    expect(confirmar).toBeEnabled();
    await usuario.dblClick(confirmar);
    await waitFor(() => expect(servidor.de("POST", "/marcar")).toHaveLength(1));
    expect(servidor.de("POST", "/marcar")[0]?.cuerpo).toEqual({ estado: "publicado" });
  });

  it("Marcar envía el enlace si se escribe y lo bloquea si no es http(s)", async () => {
    const { servidor, usuario, dialogo } = await abrirMarcar();
    const campo = within(dialogo).getByLabelText(/Enlace de la publicación/);
    const confirmar = within(dialogo).getByRole("button", { name: "Marcar como publicado" });
    await usuario.type(campo, "youtube.com/x");
    expect(confirmar).toBeDisabled();
    await usuario.clear(campo);
    await usuario.type(campo, "https://ejemplo.invalid/v");
    expect(confirmar).toBeEnabled();
    await usuario.click(confirmar);
    await waitFor(() => expect(servidor.de("POST", "/marcar")).toHaveLength(1));
    expect(servidor.de("POST", "/marcar")[0]?.cuerpo).toEqual({
      estado: "publicado",
      url: "https://ejemplo.invalid/v",
    });
  });

  it("Marcar prellena el enlace que la red ya tenía guardado", async () => {
    const vista = aprobado({ redes: { youtube: { url: "https://ejemplo.invalid/previa" } } });
    const { dialogo } = await abrirMarcar(vista);
    expect(within(dialogo).getByLabelText(/Enlace de la publicación/)).toHaveValue(
      "https://ejemplo.invalid/previa",
    );
  });
});

describe("Estudio: Corregir", () => {
  it("lleva al primer campo con error", async () => {
    instalarServidorFalso([vistaDe(crearEpisodio({ redes: { youtube: { texto: "" } } }))]);
    const { usuario } = await abrirEpisodio();
    const boton = screen.getByRole("button", { name: "Corregir" });
    await usuario.click(boton);
    await waitFor(() => expect(screen.getByLabelText("Texto")).toHaveFocus());
    expect(screen.getByLabelText("Texto")).toHaveAttribute("aria-invalid", "true");
  });
});

const sinPortapapeles = () =>
  Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });

describe("Copiar texto", () => {
  it("sin navigator.clipboard (HTTP de la red local) usa textarea + execCommand", async () => {
    let copiado = "";
    const execCommand = vi.fn((orden: string) => {
      copiado = document.querySelector<HTMLTextAreaElement>("textarea[readonly]")?.value ?? "";
      return orden === "copy";
    });
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });

    instalarServidorFalso([aprobado()]);
    const { usuario } = await abrirEpisodio();
    // Después de setup(): user-event instala su propio portapapeles de prueba.
    sinPortapapeles();
    await usuario.click(screen.getByRole("button", { name: "Copiar texto de YouTube" }));
    expect(execCommand).toHaveBeenCalledWith("copy");
    expect(copiado).toBe("Los leones duermen mucho.\n\n#leones #niños");
    expect(await screen.findByText("Texto de YouTube copiado.")).toBeInTheDocument();
    // No deja el textarea temporal en la página.
    expect(document.querySelectorAll("textarea[readonly][aria-hidden]")).toHaveLength(0);
  });

  it("con navigator.clipboard lo usa", async () => {
    const escribir = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: escribir },
      configurable: true,
    });
    expect(await copiarTexto("hola")).toBe(true);
    expect(escribir).toHaveBeenCalledWith("hola");
  });

  it("devuelve false si ningún método funciona", async () => {
    sinPortapapeles();
    Object.defineProperty(document, "execCommand", { value: () => false, configurable: true });
    expect(await copiarTexto("hola")).toBe(false);
  });
});

describe("Estudio: enlace «Ver en la red»", () => {
  const conUrl = (url: string) =>
    vistaDe(
      crearEpisodio({
        todas: { estado: "aprobado" },
        redes: { youtube: { estado: "publicado", idRemoto: "remoto-1", url } },
      }),
    );

  it.each([
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "//ejemplo.invalid/x",
    "ftp://ejemplo.invalid/x",
  ])("no pinta un enlace si la URL no es http(s): %s", async (url) => {
    instalarServidorFalso([conUrl(url)]);
    await abrirEpisodio();
    expect(screen.queryByRole("link", { name: /Ver en YouTube/ })).toBeNull();
  });

  it("sí lo pinta con http y https", async () => {
    instalarServidorFalso([conUrl("https://ejemplo.invalid/youtube/1")]);
    await abrirEpisodio();
    expect(screen.getByRole("link", { name: /Ver en YouTube/ })).toHaveAttribute(
      "href",
      "https://ejemplo.invalid/youtube/1",
    );
  });
});

describe("Estudio: aprobar con todo a la vista y simulador marcado", () => {
  it("Aprobar muestra la portada, el texto sin recortar y la casilla fuera del contenido", async () => {
    instalarServidorFalso([borrador()]);
    const { usuario } = await abrirEpisodio();
    await usuario.click(screen.getByRole("button", { name: "Aprobar" }));
    const dialogo = await screen.findByRole("alertdialog", { name: "Aprobar el episodio" });
    expect(within(dialogo).getByRole("img", { name: `Portada de ${ID}` })).toBeInTheDocument();
    expect(dialogo.querySelector("[class*='line-clamp']")).toBeNull();
    // La casilla vive en el pie fijo: no comparte contenedor con la lista de textos.
    const casilla = within(dialogo).getByLabelText("Revisé el video y los textos");
    const cuerpo = within(dialogo).getByRole("list").parentElement;
    expect(cuerpo).not.toContainElement(casilla);
  });

  it("Programar / Subir avisa dentro del diálogo que es un simulador", async () => {
    const servidor = instalarServidorFalso([aprobado()]);
    servidor.responder(`POST /api/episodios/${ID}/simular`, () => ({ cuerpo: simulacionOk }));
    const { usuario } = await abrirEpisodio();
    await usuario.click(screen.getByRole("button", { name: "Programar / Subir" }));
    const dialogo = await screen.findByRole("alertdialog");
    expect(within(dialogo).getByText(/Modo simulador: nada se envía/)).toBeInTheDocument();
    await usuario.click(within(dialogo).getByLabelText("YouTube"));
    const [linea] = await within(dialogo).findAllByText(/Se programaría/);
    expect(linea).toHaveTextContent("(simulado)");
  });
});

describe("Estudio: eliminar episodio", () => {
  async function abrirEliminar(usuario: ReturnType<typeof userEvent.setup>) {
    await usuario.click(screen.getByRole("button", { name: "Más acciones" }));
    await usuario.click(await screen.findByRole("menuitem", { name: /Eliminar episodio/ }));
    const dialogo = await screen.findByRole("alertdialog", { name: `Eliminar ${ID}` });
    const confirmar = within(dialogo).getByRole("button", { name: "Eliminar episodio" });
    expect(confirmar).toBeDisabled();
    await usuario.click(within(dialogo).getByLabelText("Entiendo que se borrará de la cola de v2"));
    return { dialogo, confirmar };
  }

  it.each([
    ["en borrador", borrador, false],
    ["aprobado", aprobado, false],
    ["con cambios sin guardar", borrador, true],
  ])("%s: exige la casilla, envía una vez y sale sin preguntar", async (_caso, vista, sucio) => {
    const servidor = instalarServidorFalso([vista()]);
    const { usuario, router, cliente } = await abrirEpisodio();
    if (sucio) await usuario.type(screen.getByLabelText("Texto"), " sin guardar");
    const { confirmar } = await abrirEliminar(usuario);
    act(() => {
      confirmar.click();
      confirmar.click();
    });

    expect(await screen.findByText(/^Episodio eliminado/)).toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe("/estudio"));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(servidor.de("POST", "/eliminar")).toHaveLength(1);
    expect(servidor.de("POST", "/eliminar")[0]).toMatchObject({
      ruta: `/api/episodios/${ID}/eliminar`,
      cuerpo: { confirmado: true },
    });
    expect(localStorage.getItem(`vp:borrador:${ID}`)).toBeNull();
    // La consulta del borrado se olvida sin haberla vuelto a pedir.
    await waitFor(() => expect(cliente.getQueryData(["episodio", ID])).toBeUndefined());
    const ultimas = servidor.llamadas.slice(
      servidor.llamadas.findIndex((l) => l.ruta.endsWith("/eliminar")) + 1,
    );
    expect(ultimas.filter((l) => l.ruta === `/api/episodios/${ID}`)).toEqual([]);
  });

  it("si el servidor lo rechaza, muestra el motivo y sigue abierto", async () => {
    const servidor = instalarServidorFalso([borrador()]);
    servidor.responder(`POST /api/episodios/${ID}/eliminar`, () => ({
      estado: 409,
      cuerpo: { error: { codigo: "bloqueado", mensaje: "Hay una subida sin confirmar." } },
    }));
    const { usuario } = await abrirEpisodio();
    const { dialogo, confirmar } = await abrirEliminar(usuario);
    await usuario.click(confirmar);
    expect(await within(dialogo).findByText("Hay una subida sin confirmar.")).toBeInTheDocument();
    expect(confirmar).toBeEnabled();
  });

  it("en solo lectura aparece inactivo y dice por qué", async () => {
    const servidor = instalarServidorFalso([enPlataforma()]);
    const { usuario } = await abrirEpisodio();
    await usuario.click(screen.getByRole("button", { name: "Más acciones" }));
    const opcion = await screen.findByRole("menuitem", { name: /Eliminar episodio/ });
    expect(opcion).toHaveAttribute("aria-disabled", "true");
    expect(opcion).toHaveTextContent("Ya en plataforma");
    await usuario.click(opcion);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(servidor.de("POST", "/eliminar")).toHaveLength(0);
  });
});
