import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { claves } from "../../src/web/api/consultas.ts";
import { deEpisodio } from "../../src/web/estudio/formulario.ts";
import { crearEpisodio } from "../apoyo/fabricas.ts";
import { borrador, instalarServidorFalso, montar, vistaDe } from "./apoyo.tsx";

const ID = "ep01-prueba";
const RUTA = `/estudio/${ID}`;
const TEXTO_ORIGINAL = "Los leones duermen mucho.";

const conTexto = (texto: string, version = 2) =>
  vistaDe(crearEpisodio({ version, redes: { youtube: { texto } } }));

async function abrir(ruta = RUTA) {
  const pantalla = montar(ruta);
  const area = (await screen.findByLabelText("Texto")) as HTMLTextAreaElement;
  return { ...pantalla, area, usuario: userEvent.setup() };
}

describe("Estudio: borrador y guardado", () => {
  it("editar → sucio → guardar → limpio; el texto no lleva maxLength", async () => {
    const servidor = instalarServidorFalso([borrador()]);
    servidor.responder(`PUT /api/episodios/${ID}`, () => ({
      cuerpo: {
        episodio: conTexto(`${TEXTO_ORIGINAL} Más.`),
        cambios: ["youtube.texto"],
        invalidada: false,
      },
    }));
    const { area, usuario } = await abrir();
    expect(area).not.toHaveAttribute("maxlength");
    expect(screen.getByRole("button", { name: "Aprobar" })).toBeInTheDocument();

    await usuario.type(area, " Más.");
    expect(await screen.findByRole("button", { name: "Guardar" })).toBeInTheDocument();
    expect(screen.getByText("Cambios sin guardar")).toBeInTheDocument();

    await usuario.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Guardar" })).toBeNull());
    expect(screen.getByRole("button", { name: "Aprobar" })).toBeInTheDocument();
    expect(area).toHaveValue(`${TEXTO_ORIGINAL} Más.`);
    expect(servidor.de("PUT", ID)).toHaveLength(1);
    const cuerpo = servidor.de("PUT", ID)[0]?.cuerpo as {
      version: number;
      redes: { youtube: { texto: string } };
    };
    expect(cuerpo.version).toBe(1);
    expect(cuerpo.redes.youtube.texto).toBe(`${TEXTO_ORIGINAL} Más.`);
    expect(localStorage.getItem(`vp:borrador:${ID}`)).toBeNull();
  });

  it("Ctrl+S guarda y siempre evita el diálogo del navegador", async () => {
    const servidor = instalarServidorFalso([borrador()]);
    servidor.responder(`PUT /api/episodios/${ID}`, () => ({
      cuerpo: { episodio: conTexto("Nuevo"), cambios: ["youtube.texto"], invalidada: false },
    }));
    const { area, usuario } = await abrir();

    const sinCambios = new KeyboardEvent("keydown", {
      key: "s",
      ctrlKey: true,
      cancelable: true,
      bubbles: true,
    });
    window.dispatchEvent(sinCambios);
    expect(sinCambios.defaultPrevented).toBe(true);
    expect(servidor.de("PUT", ID)).toHaveLength(0);

    await usuario.clear(area);
    await usuario.type(area, "Nuevo");
    await usuario.keyboard("{Control>}s{/Control}");
    await waitFor(() => expect(servidor.de("PUT", ID)).toHaveLength(1));
    const conMeta = new KeyboardEvent("keydown", {
      key: "S",
      metaKey: true,
      cancelable: true,
      bubbles: true,
    });
    window.dispatchEvent(conMeta);
    expect(conMeta.defaultPrevented).toBe(true);
  });

  it("un refresco de datos no pisa lo escrito, pero sí actualiza lo limpio", async () => {
    const servidor = instalarServidorFalso([borrador()]);
    const { area, usuario, cliente } = await abrir();

    // Limpio: el refresco llega a pantalla.
    servidor.poner(conTexto("Texto de otro lado"));
    await act(() => cliente.invalidateQueries({ queryKey: claves.episodio(ID) }));
    await waitFor(() => expect(area).toHaveValue("Texto de otro lado"));

    // Sucio: el refresco no toca lo escrito.
    await usuario.type(area, " mío");
    servidor.poner(conTexto("Otro texto distinto", 3));
    await act(() => cliente.invalidateQueries({ queryKey: claves.episodio(ID) }));
    await waitFor(() =>
      expect(servidor.de("GET", `/api/episodios/${ID}`).length).toBeGreaterThan(2),
    );
    expect(area).toHaveValue("Texto de otro lado mío");
  });

  it("copia local con retardo (vp:borrador:<id> con versión) y la borra al descartar", async () => {
    instalarServidorFalso([borrador()]);
    const { area, usuario } = await abrir();
    await usuario.type(area, " x");
    await waitFor(() => expect(localStorage.getItem(`vp:borrador:${ID}`)).not.toBeNull());
    const guardado = JSON.parse(localStorage.getItem(`vp:borrador:${ID}`) ?? "{}");
    expect(guardado.version).toBe(1);
    expect(guardado.valores.redes.youtube.texto).toBe(`${TEXTO_ORIGINAL} x`);

    await usuario.click(screen.getByRole("button", { name: "Más acciones" }));
    await usuario.click(await screen.findByRole("menuitem", { name: /Descartar mis cambios/ }));
    // Descartar se confirma: sin el «sí», lo escrito sigue ahí.
    expect(area).toHaveValue(`${TEXTO_ORIGINAL} x`);
    await usuario.click(await screen.findByRole("button", { name: "Descartar cambios" }));
    await waitFor(() => expect(area).toHaveValue(TEXTO_ORIGINAL));
    expect(localStorage.getItem(`vp:borrador:${ID}`)).toBeNull();
  });

  it("beforeunload solo avisa si hay cambios", async () => {
    instalarServidorFalso([borrador()]);
    const { area, usuario } = await abrir();
    const limpio = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(limpio);
    expect(limpio.defaultPrevented).toBe(false);

    await usuario.type(area, "!");
    const sucio = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(sucio);
    expect(sucio.defaultPrevented).toBe(true);

    // Volver al texto original deja de ser un cambio.
    await usuario.type(area, "{Backspace}");
    const revertido = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(revertido);
    expect(revertido.defaultPrevented).toBe(false);
    expect(screen.queryByRole("button", { name: "Guardar" })).toBeNull();
  });

  it("recupera un borrador de la última vez y permite descartarlo", async () => {
    instalarServidorFalso([borrador()]);
    const escrito = deEpisodio(borrador());
    escrito.redes.youtube.texto = "Escrito antes de cerrar";
    const guardar = () =>
      localStorage.setItem(
        `vp:borrador:${ID}`,
        JSON.stringify({ version: 1, guardadoEn: "2030-01-01T00:00:00.000Z", valores: escrito }),
      );

    guardar();
    const primero = await abrir();
    await primero.usuario.click(await screen.findByRole("button", { name: "Recuperar borrador" }));
    expect(primero.area).toHaveValue("Escrito antes de cerrar");
    expect(screen.getByRole("button", { name: "Guardar" })).toBeInTheDocument();
    primero.unmount();

    guardar();
    const segundo = await abrir();
    await segundo.usuario.click(await screen.findByRole("button", { name: "Descartar borrador" }));
    // Se confirma: hasta entonces el borrador sigue guardado.
    expect(localStorage.getItem(`vp:borrador:${ID}`)).not.toBeNull();
    await segundo.usuario.click(
      await screen.findByRole("button", { name: "Descartar definitivamente" }),
    );
    expect(segundo.area).toHaveValue(TEXTO_ORIGINAL);
    expect(localStorage.getItem(`vp:borrador:${ID}`)).toBeNull();
  });

  it("si el almacenamiento local lanza excepciones, editar sigue funcionando", async () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("lleno");
    });
    vi.spyOn(Storage.prototype, "removeItem").mockImplementation(() => {
      throw new Error("bloqueado");
    });
    instalarServidorFalso([borrador()]);
    const { area, usuario } = await abrir();
    await usuario.type(area, " seguro");
    expect(await screen.findByRole("button", { name: "Guardar" })).toBeInTheDocument();
    expect(area).toHaveValue(`${TEXTO_ORIGINAL} seguro`);
    await new Promise((r) => setTimeout(r, 400));
    expect(area).toHaveValue(`${TEXTO_ORIGINAL} seguro`);
  });
});

describe("Estudio: cambiar de episodio con cambios sin guardar", () => {
  const dos = () => [borrador(), vistaDe(crearEpisodio({ numero: 2 }))];
  const irAlSegundo = async (usuario: ReturnType<typeof userEvent.setup>) => {
    const lista = screen.getByRole("complementary", { name: "Episodios" });
    await usuario.click(within(lista).getByRole("link", { name: /ep02-prueba/ }));
  };

  it("«Seguir editando» se queda y conserva lo escrito", async () => {
    instalarServidorFalso(dos());
    const { area, usuario, router } = await abrir();
    await usuario.type(area, " pendiente");
    await irAlSegundo(usuario);

    const dialogo = await screen.findByRole("alertdialog", { name: "Tienes cambios sin guardar" });
    await waitFor(() =>
      expect(within(dialogo).getByRole("button", { name: "Seguir editando" })).toHaveFocus(),
    );
    await usuario.click(within(dialogo).getByRole("button", { name: "Seguir editando" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(router.state.location.pathname).toBe(RUTA);
    expect(area).toHaveValue(`${TEXTO_ORIGINAL} pendiente`);
  });

  it("«Descartar y salir» cambia de episodio sin guardar", async () => {
    const servidor = instalarServidorFalso(dos());
    const { area, usuario, router } = await abrir();
    await usuario.type(area, " se pierde");
    await irAlSegundo(usuario);
    await usuario.click(await screen.findByRole("button", { name: "Descartar y salir" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/estudio/ep02-prueba"));
    expect(servidor.de("PUT", "/api/episodios")).toHaveLength(0);
    expect(
      await screen.findByRole("heading", { level: 1, name: "ep02-prueba" }),
    ).toBeInTheDocument();
    expect(localStorage.getItem(`vp:borrador:${ID}`)).toBeNull();
  });

  it("«Guardar y salir» guarda y luego cambia de episodio", async () => {
    const servidor = instalarServidorFalso(dos());
    servidor.responder(`PUT /api/episodios/${ID}`, () => ({
      cuerpo: {
        episodio: conTexto(`${TEXTO_ORIGINAL} listo`),
        cambios: ["youtube.texto"],
        invalidada: false,
      },
    }));
    const { area, usuario, router } = await abrir();
    await usuario.type(area, " listo");
    await irAlSegundo(usuario);
    await usuario.click(await screen.findByRole("button", { name: "Guardar y salir" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/estudio/ep02-prueba"));
    expect(servidor.de("PUT", ID)).toHaveLength(1);
  });

  it("si guardar falla, «Guardar y salir» no sale", async () => {
    const servidor = instalarServidorFalso(dos());
    servidor.responder(`PUT /api/episodios/${ID}`, () => ({
      estado: 400,
      cuerpo: { error: { codigo: "datos_invalidos", mensaje: "Datos inválidos." } },
    }));
    const { area, usuario, router } = await abrir();
    await usuario.type(area, " falla");
    await irAlSegundo(usuario);
    await usuario.click(await screen.findByRole("button", { name: "Guardar y salir" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(router.state.location.pathname).toBe(RUTA);
    expect(await screen.findByText("Datos inválidos.")).toBeInTheDocument();
  });

  it("cambiar de pestaña de red no pide nada", async () => {
    instalarServidorFalso(dos());
    const { area, usuario, router } = await abrir();
    await usuario.type(area, " ok");
    await usuario.click(screen.getByRole("tab", { name: /TikTok/ }));
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(router.state.location.search).toBe("?red=tiktok");
    await usuario.click(screen.getByRole("tab", { name: /YouTube/ }));
    expect(await screen.findByLabelText("Texto")).toHaveValue(`${TEXTO_ORIGINAL} ok`);
  });
});

describe("Estudio: conflicto 409", () => {
  async function conConflicto() {
    const servidor = instalarServidorFalso([borrador()]);
    let intentos = 0;
    servidor.responder(`PUT /api/episodios/${ID}`, () => {
      intentos += 1;
      return intentos === 1
        ? { estado: 409, cuerpo: { error: { codigo: "version_obsoleta", mensaje: "Cambió." } } }
        : {
            cuerpo: {
              episodio: conTexto(`${TEXTO_ORIGINAL} mío`, 6),
              cambios: ["youtube.texto"],
              invalidada: false,
            },
          };
    });
    const pantalla = await abrir();
    servidor.poner(conTexto("Versión de otro", 5));
    await pantalla.usuario.type(pantalla.area, " mío");
    await pantalla.usuario.click(screen.getByRole("button", { name: "Guardar" }));
    const dialogo = await screen.findByRole("alertdialog", { name: /cambió mientras lo editabas/ });
    return { ...pantalla, servidor, dialogo };
  }

  it("«Mantener lo mío» guarda lo escrito sobre la versión más reciente", async () => {
    const { servidor, dialogo, usuario } = await conConflicto();
    await usuario.click(within(dialogo).getByRole("button", { name: "Mantener lo mío" }));
    await waitFor(() => expect(servidor.de("PUT", ID)).toHaveLength(2));
    const [primera, segunda] = servidor
      .de("PUT", ID)
      .map((l) => (l.cuerpo as { version: number }).version);
    expect(primera).toBe(1);
    expect(segunda).toBe(5);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Guardar" })).toBeNull());
  });

  it("«Usar lo guardado» descarta lo escrito y muestra la versión del servidor", async () => {
    const { servidor, area, dialogo, usuario } = await conConflicto();
    await usuario.click(within(dialogo).getByRole("button", { name: "Usar lo guardado" }));
    await waitFor(() => expect(area).toHaveValue("Versión de otro"));
    expect(servidor.de("PUT", ID)).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Guardar" })).toBeNull();
  });
});
