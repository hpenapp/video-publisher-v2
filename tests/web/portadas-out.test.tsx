import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { EntranteVista, EpisodioVista } from "../../src/web/api/tipos.ts";
import { fechaRelativa, SHA_PORTADA, SHA_VIDEO } from "../apoyo/fabricas.ts";
import { aprobado, borrador, instalarServidorFalso, montar } from "./apoyo.tsx";

const ID = "ep01-prueba";
const PORTADA_OUT = "out/001-prueba/portada-001-prueba-1080x1920.png";
const VIDEO_OUT = "out/001-prueba/001-prueba-v2.mp4";

const conSalida = (
  vista: EpisodioVista,
  cambios: Partial<NonNullable<EpisodioVista["versionOut"]>> = {},
): EpisodioVista => ({
  ...vista,
  versionOut: {
    portada: PORTADA_OUT,
    portadaNueva: true,
    video: vista.video,
    videoNuevo: false,
    ...cambios,
  },
});

async function abrirEpisodio() {
  montar(`/estudio/${ID}`);
  await screen.findByLabelText("Texto");
  return userEvent.setup();
}

const srcPortada = `/media/${ID}/portada?v=${SHA_PORTADA}`;

describe("Portada: caché por su propio hash", () => {
  it("VistaPrevia y DialogoAprobar usan portadaSha256; el video conserva videoSha256", async () => {
    instalarServidorFalso([borrador()]);
    const usuario = await abrirEpisodio();
    const video = screen.getByLabelText(`Video de ${ID}`);
    expect(video).toHaveAttribute("src", `/media/${ID}/video?v=${SHA_VIDEO.slice(0, 8)}`);
    expect(video).toHaveAttribute("poster", srcPortada);

    await usuario.click(screen.getByRole("button", { name: "Portada" }));
    expect(screen.getByRole("img", { name: `Portada de ${ID}` })).toHaveAttribute(
      "src",
      srcPortada,
    );

    await usuario.click(screen.getByRole("button", { name: "Aprobar" }));
    const dialogo = await screen.findByRole("alertdialog", { name: "Aprobar el episodio" });
    expect(within(dialogo).getByRole("img", { name: `Portada de ${ID}` })).toHaveAttribute(
      "src",
      srcPortada,
    );
  });

  it("TarjetaEntrante usa portadaSha256", async () => {
    const texto = { titulo: null, texto: "Texto.", hashtags: [] };
    const entrante: EntranteVista = {
      id: ID,
      carpeta: "001-prueba",
      numero: 1,
      nombre: "prueba",
      estado: "por_revisar",
      nota: null,
      fechaPropuesta: fechaRelativa(1),
      videoSha256: SHA_VIDEO,
      portadaSha256: SHA_PORTADA,
      madeForKids: true,
      aiDisclosure: false,
      redes: { youtube: texto, facebook: texto, instagram: texto, tiktok: texto },
      medios: { video: true, portada: true },
      actualizadoEn: "2030-01-10T18:00:00Z",
    };
    const servidor = instalarServidorFalso([]);
    servidor.responder("GET /api/entrantes", () => ({
      cuerpo: { porRevisar: [entrante], devueltos: [] },
    }));
    montar("/revision");
    const tarjeta = await screen.findByRole("listitem", { name: ID });
    expect(within(tarjeta).getByLabelText(`Video de ${ID}`)).toHaveAttribute(
      "poster",
      `/media/entrantes/${ID}/portada?v=${SHA_PORTADA}`,
    );
  });
});

describe("SelectorMedios: out/ frente a projects/", () => {
  it("muestra la ruta completa y ofrece primero lo de out/", async () => {
    const vista = borrador();
    const servidor = instalarServidorFalso([vista]);
    servidor.responder("GET /api/descubrimiento", () => ({
      cuerpo: {
        videosNuevos: [],
        versionesNuevas: [
          { episodioId: ID, ruta: VIDEO_OUT, slug: "001-prueba", version: 2, versionActual: 1 },
        ],
        portadas: [{ ruta: PORTADA_OUT }],
      },
    }));
    const usuario = await abrirEpisodio();
    await usuario.click(screen.getByText("Cambiar video o portada"));
    const textos = (etiqueta: string) =>
      within(screen.getByLabelText(etiqueta, { selector: "select" }))
        .getAllByRole("option")
        .map((o) => o.textContent);

    await waitFor(() => expect(textos("Video")).toEqual([VIDEO_OUT, vista.video]));
    expect(textos("Portada")).toEqual(["Sin portada", PORTADA_OUT, vista.portada]);
    expect(screen.getByLabelText("Portada", { selector: "select" })).toHaveValue(vista.portada);
  });
});

describe("Estudio: aviso de versión en out/", () => {
  const casos = [
    [
      "solo portada",
      {},
      "Hay una portada nueva en out/",
      "Usar portada de out/",
      { portada: PORTADA_OUT },
    ],
    [
      "solo video",
      { portadaNueva: false, video: VIDEO_OUT, videoNuevo: true },
      "Hay un video nuevo en out/",
      "Usar video de out/",
      { video: VIDEO_OUT },
    ],
    [
      "video y portada",
      { video: VIDEO_OUT, videoNuevo: true },
      "Hay un video y una portada nuevos en out/",
      "Usar versión de out/",
      { video: VIDEO_OUT, portada: PORTADA_OUT },
    ],
  ] as const;

  it.each(casos)(
    "%s: envía solo lo nuevo, una vez",
    async (_c, cambios, titulo, boton, enviado) => {
      const vista = conSalida(borrador(), cambios);
      const servidor = instalarServidorFalso([vista]);
      servidor.responder(`PUT /api/episodios/${ID}`, () => {
        const nuevo = { ...vista, version: vista.version + 1, versionOut: null };
        servidor.poner(nuevo);
        return { cuerpo: { episodio: nuevo, cambios: [], invalidada: false } };
      });
      await abrirEpisodio();
      expect(screen.getByText(titulo)).toBeInTheDocument();
      expect(screen.queryByText(/habrá que volver a aprobarlo/)).toBeNull();

      const usar = screen.getByRole("button", { name: boton });
      act(() => {
        usar.click();
        usar.click();
      });

      await waitFor(() => expect(screen.queryByText(titulo)).toBeNull());
      expect(servidor.de("PUT", `/api/episodios/${ID}`)).toHaveLength(1);
      // Igualdad estricta: nunca viaja `portada: null` ni lo que no cambió.
      expect(servidor.de("PUT", `/api/episodios/${ID}`)[0]?.cuerpo).toStrictEqual({
        version: vista.version,
        ...enviado,
      });
    },
  );

  it("aprobado: avisa que habrá que aprobar de nuevo", async () => {
    instalarServidorFalso([conSalida(aprobado())]);
    await abrirEpisodio();
    expect(screen.getByText(/habrá que volver a aprobarlo/)).toBeInTheDocument();
    expect(screen.getByText(`Portada: ${PORTADA_OUT}`)).toBeInTheDocument();
  });

  it("con cambios sin guardar no deja aplicarlo", async () => {
    instalarServidorFalso([conSalida(borrador())]);
    const usuario = await abrirEpisodio();
    await usuario.type(screen.getByLabelText("Texto"), " más");
    expect(screen.getByRole("button", { name: "Usar portada de out/" })).toBeDisabled();
    expect(screen.getByText(/Guarda o descarta tus cambios/)).toBeInTheDocument();
  });

  it("si el servidor lo rechaza, muestra el motivo y permite reintentar", async () => {
    const servidor = instalarServidorFalso([conSalida(borrador())]);
    servidor.responder(`PUT /api/episodios/${ID}`, () => ({
      estado: 400,
      cuerpo: { error: { codigo: "datos_invalidos", mensaje: "Esa portada ya no está." } },
    }));
    const usuario = await abrirEpisodio();
    await usuario.click(screen.getByRole("button", { name: "Usar portada de out/" }));
    expect(await screen.findByText("Esa portada ya no está.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Usar portada de out/" })).toBeEnabled();
  });

  it("sin versionOut no hay aviso", async () => {
    instalarServidorFalso([borrador()]);
    await abrirEpisodio();
    expect(screen.queryByText(/en out\//)).toBeNull();
  });
});
