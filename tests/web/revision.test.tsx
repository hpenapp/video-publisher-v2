import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import type { EntranteVista, ListaEntrantes } from "../../src/web/api/tipos.ts";
import { textoDeCorrecciones } from "../../src/web/revision/correcciones.ts";
import { fechaRelativa } from "../apoyo/fabricas.ts";
import { instalarServidorFalso, montar } from "./apoyo.tsx";

const texto = (red: string) => ({
  titulo: red === "youtube" ? "Un título de prueba" : null,
  texto: `Texto de ${red}.`,
  hashtags: ["#leones"],
});

function entrante(numero: number, cambios: Partial<EntranteVista> = {}): EntranteVista {
  return {
    id: `ep${String(numero).padStart(2, "0")}-prueba`,
    carpeta: `${String(numero).padStart(3, "0")}-prueba`,
    numero,
    nombre: "prueba",
    estado: "por_revisar",
    nota: null,
    fechaPropuesta: fechaRelativa(numero),
    videoSha256: "a".repeat(64),
    portadaSha256: "b".repeat(64),
    madeForKids: true,
    aiDisclosure: false,
    redes: {
      youtube: texto("YouTube"),
      facebook: texto("Facebook"),
      instagram: texto("Instagram"),
      tiktok: texto("TikTok"),
    },
    medios: { video: true, portada: true },
    actualizadoEn: "2030-01-10T18:00:00Z",
    ...cambios,
  };
}

/** Servidor falso con una bandeja que cambia al aceptar o devolver. */
function bandeja(inicial: ListaEntrantes) {
  const estado: ListaEntrantes = structuredClone(inicial);
  const servidor = instalarServidorFalso([]);
  servidor.responder("GET /api/entrantes", () => ({ cuerpo: estado }));
  servidor.responder("POST /api/entrantes/aceptar-lote", ({ cuerpo }) => {
    const { ids } = cuerpo as { ids: string[] };
    estado.porRevisar = estado.porRevisar.filter((e) => !ids.includes(e.id));
    return { cuerpo: { aceptados: ids, errores: [] } };
  });
  for (const e of [...inicial.porRevisar]) {
    servidor.responder(`POST /api/entrantes/${e.id}/aceptar`, () => {
      estado.porRevisar = estado.porRevisar.filter((x) => x.id !== e.id);
      return { cuerpo: { episodioId: e.id } };
    });
    servidor.responder(`POST /api/entrantes/${e.id}/devolver`, ({ cuerpo }) => {
      estado.porRevisar = estado.porRevisar.filter((x) => x.id !== e.id);
      estado.devueltos.push({ ...e, estado: "devuelto", nota: (cuerpo as { nota: string }).nota });
      return { cuerpo: {} };
    });
  }
  return servidor;
}

describe("Por revisar", () => {
  it("sin nada: estado vacío claro y sin contador en el menú", async () => {
    bandeja({ porRevisar: [], devueltos: [] });
    montar("/revision");

    expect(await screen.findByText("No hay episodios por revisar")).toBeInTheDocument();
    expect(screen.getByText(/Ningún episodio devuelto/)).toBeInTheDocument();
    expect(screen.queryByText(/^\d+ episodios? por revisar$/)).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: /Por revisar/ })).toBeInTheDocument();
  });

  it("lista con video, portada y textos por red; el menú muestra el contador", async () => {
    bandeja({ porRevisar: [entrante(1), entrante(2)], devueltos: [] });
    montar("/revision");

    const tarjeta = await screen.findByRole("listitem", { name: "ep01-prueba" });
    const video = within(tarjeta).getByLabelText("Video de ep01-prueba");
    expect(video).toHaveAttribute(
      "src",
      expect.stringContaining("/media/entrantes/ep01-prueba/video"),
    );
    expect(within(tarjeta).getByText(/Fecha propuesta/)).toBeInTheDocument();
    const textos = within(tarjeta).getByRole("region", { name: "Texto de TikTok" });
    expect(textos).toHaveTextContent("Texto de TikTok.");
    expect(screen.getAllByText("2 episodios por revisar").length).toBeGreaterThan(0);
  });

  it("Aceptar: la fecha propuesta se puede editar y se envía; el foco pasa al encabezado", async () => {
    const servidor = bandeja({ porRevisar: [entrante(1), entrante(2)], devueltos: [] });
    const usuario = userEvent.setup();
    montar("/revision");
    const tarjeta = await screen.findByRole("listitem", { name: "ep01-prueba" });

    await usuario.click(within(tarjeta).getByRole("button", { name: "Aceptar" }));

    const dialogo = await screen.findByRole("alertdialog", { name: "Aceptar ep01-prueba" });
    expect(within(dialogo).getByRole("button", { name: "Cancelar" })).toHaveFocus();
    const fecha = within(dialogo).getByLabelText("Día de salida");
    expect(fecha).toHaveValue(fechaRelativa(1).slice(0, 10));
    await usuario.clear(fecha);
    await usuario.type(fecha, "2031-05-06");
    await usuario.click(within(dialogo).getByRole("button", { name: "Aceptar episodio" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    const [llamada] = servidor.de("POST", "/api/entrantes/ep01-prueba/aceptar");
    expect(llamada?.cuerpo).toEqual({ fechaHora: "2031-05-06T15:00:00-06:00" });
    await waitFor(() =>
      expect(screen.queryByRole("listitem", { name: "ep01-prueba" })).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.getByRole("heading", { level: 1, name: /Por revisar/ })).toHaveFocus(),
    );
  });

  it("Aceptar: una fecha inválida deshabilita el botón y no envía", async () => {
    const servidor = bandeja({ porRevisar: [entrante(1)], devueltos: [] });
    const usuario = userEvent.setup();
    montar("/revision");
    await usuario.click(await screen.findByRole("button", { name: "Aceptar" }));
    const dialogo = await screen.findByRole("alertdialog");

    await usuario.clear(within(dialogo).getByLabelText("Día de salida"));

    expect(within(dialogo).getByRole("button", { name: "Aceptar episodio" })).toBeDisabled();
    expect(servidor.de("POST", "/aceptar")).toHaveLength(0);
  });

  it("Devolver exige una nota; con ella pasa a «Devueltos» y se puede copiar el texto de correcciones", async () => {
    const servidor = bandeja({ porRevisar: [entrante(1)], devueltos: [] });
    const escribirTexto = vi.fn().mockResolvedValue(undefined);
    const usuario = userEvent.setup();
    // `setup()` instala su propio portapapeles: el de la prueba va después.
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: escribirTexto },
      configurable: true,
    });
    montar("/revision");
    await usuario.click(await screen.findByRole("button", { name: "Devolver" }));
    const dialogo = await screen.findByRole("alertdialog", { name: "Devolver ep01-prueba" });

    await usuario.click(within(dialogo).getByRole("button", { name: "Devolver con nota" }));
    expect(await within(dialogo).findByText("Escribe qué hay que corregir.")).toBeInTheDocument();
    expect(servidor.de("POST", "/devolver")).toHaveLength(0);

    await usuario.type(within(dialogo).getByLabelText(/Qué hay que corregir/), "Falta el final.");
    await usuario.click(within(dialogo).getByRole("button", { name: "Devolver con nota" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(servidor.de("POST", "/devolver")[0]?.cuerpo).toEqual({ nota: "Falta el final." });
    const seccion = await screen.findByRole("region", { name: /Devueltos/ });
    expect(within(seccion).getByText("Falta el final.")).toBeInTheDocument();

    await usuario.click(
      within(seccion).getByRole("button", { name: "Copiar correcciones para content-creator" }),
    );
    await waitFor(() => expect(escribirTexto).toHaveBeenCalledOnce());
    const copiado = escribirTexto.mock.calls[0]?.[0] as string;
    expect(copiado).toContain("out/001-prueba/");
    expect(copiado).toContain("Nota: Falta el final.");
    expect(copiado).toContain("Confirmado: sí");
  });

  it("selección múltiple: acepta varios en lote con un solo envío", async () => {
    const servidor = bandeja({
      porRevisar: [entrante(1), entrante(2), entrante(3)],
      devueltos: [],
    });
    const usuario = userEvent.setup();
    montar("/revision");
    await screen.findByRole("listitem", { name: "ep01-prueba" });
    const lote = screen.getByRole("button", { name: /Aceptar elegidos/ });
    expect(lote).toBeDisabled();

    await usuario.click(screen.getByLabelText("Elegir ep01-prueba"));
    await usuario.click(screen.getByLabelText("Elegir ep03-prueba"));
    expect(screen.getByRole("button", { name: "Aceptar elegidos (2)" })).toBeEnabled();
    await usuario.click(screen.getByRole("button", { name: "Aceptar elegidos (2)" }));
    const dialogo = await screen.findByRole("alertdialog", { name: "Aceptar 2 episodios" });
    await usuario.click(within(dialogo).getByRole("button", { name: "Aceptar todos" }));

    await waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(servidor.de("POST", "/aceptar-lote")[0]?.cuerpo).toEqual({
      ids: ["ep01-prueba", "ep03-prueba"],
    });
    await waitFor(() =>
      expect(screen.queryByRole("listitem", { name: "ep03-prueba" })).not.toBeInTheDocument(),
    );
    expect(screen.getByRole("listitem", { name: "ep02-prueba" })).toBeInTheDocument();
  });

  it("una versión nueva reabierta muestra la nota anterior", async () => {
    bandeja({
      porRevisar: [entrante(1, { nota: "Falta el final." })],
      devueltos: [],
    });
    montar("/revision");

    expect(await screen.findByRole("note")).toHaveTextContent("Falta el final.");
  });

  it("un error del servidor al aceptar se muestra en el diálogo y no lo cierra", async () => {
    const servidor = bandeja({ porRevisar: [entrante(1)], devueltos: [] });
    servidor.responder("POST /api/entrantes/ep01-prueba/aceptar", () => ({
      estado: 409,
      cuerpo: { error: { codigo: "bloqueado", mensaje: "Ese episodio ya se aceptó." } },
    }));
    const usuario = userEvent.setup();
    montar("/revision");
    await usuario.click(await screen.findByRole("button", { name: "Aceptar" }));
    const dialogo = await screen.findByRole("alertdialog");

    await usuario.click(within(dialogo).getByRole("button", { name: "Aceptar episodio" }));

    expect(await within(dialogo).findByText("Ese episodio ya se aceptó.")).toBeInTheDocument();
  });
});

describe("Por revisar: errores", () => {
  it("fecha pasada al aceptar: el diálogo muestra el error y no se cierra", async () => {
    const servidor = bandeja({ porRevisar: [entrante(1)], devueltos: [] });
    servidor.responder("POST /api/entrantes/ep01-prueba/aceptar", () => ({
      estado: 400,
      cuerpo: {
        error: { codigo: "datos_invalidos", mensaje: "La fecha ya pasó: elige una posterior." },
      },
    }));
    const usuario = userEvent.setup();
    montar("/revision");
    await usuario.click(await screen.findByRole("button", { name: "Aceptar" }));
    const dialogo = await screen.findByRole("alertdialog");

    await usuario.click(within(dialogo).getByRole("button", { name: "Aceptar episodio" }));

    expect(await within(dialogo).findByText(/La fecha ya pasó/)).toBeInTheDocument();
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("lote con errores: los muestra por entrada y no se cierra", async () => {
    const servidor = bandeja({ porRevisar: [entrante(1), entrante(2)], devueltos: [] });
    servidor.responder("POST /api/entrantes/aceptar-lote", () => ({
      cuerpo: {
        aceptados: ["ep02-prueba"],
        errores: [{ id: "ep01-prueba", motivo: "La fecha ya pasó: elige una posterior." }],
      },
    }));
    const usuario = userEvent.setup();
    montar("/revision");
    await usuario.click(await screen.findByRole("button", { name: "Elegir todos" }));
    await usuario.click(screen.getByRole("button", { name: /Aceptar elegidos/ }));
    const dialogo = await screen.findByRole("alertdialog");
    await usuario.click(within(dialogo).getByRole("button", { name: "Aceptar todos" }));

    const lista = await within(dialogo).findByRole("list", { name: "Errores por episodio" });
    expect(lista).toHaveTextContent("ep01-prueba: La fecha ya pasó: elige una posterior.");
  });
});

describe("texto de correcciones", () => {
  it("lista cada devuelto con su carpeta y nota, e indica cómo volver a confirmar", () => {
    const texto = textoDeCorrecciones([
      entrante(4, { estado: "devuelto", nota: "Cambia el título." }),
      entrante(9, { estado: "devuelto", nota: "Portada borrosa." }),
    ]);

    expect(texto).toContain("2 episodios devueltos");
    expect(texto).toContain("Episodio 4 · carpeta out/004-prueba/");
    expect(texto).toContain("Nota: Cambia el título.");
    expect(texto).toContain("Episodio 9 · carpeta out/009-prueba/");
    expect(texto).toContain("«- Confirmado: sí»");
  });

  it("sin devueltos no hay texto", () => {
    expect(textoDeCorrecciones([])).toBe("");
  });
});
