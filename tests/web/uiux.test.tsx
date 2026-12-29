/** Comportamientos de la revisión UI/UX (`docs/revision-uiux.md`). */
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { claves } from "../../src/web/api/consultas.ts";
import { ProveedorAvisos, useAvisos } from "../../src/web/ui/Avisos.tsx";
import { tituloDe } from "../../src/web/ui/titulo.ts";
import { borrador, enPlataforma, instalarServidorFalso, montar } from "./apoyo.tsx";

const ID = borrador().id;

function Disparador() {
  const { avisar } = useAvisos();
  return (
    <>
      <button type="button" onClick={() => avisar("error", "No se pudo")}>
        fallar
      </button>
      <button type="button" onClick={() => avisar("exito", "Hecho")}>
        lograr
      </button>
    </>
  );
}

describe("Avisos", () => {
  afterEach(() => vi.useRealTimers());

  it("un error se queda hasta cerrarlo; un éxito caduca", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    render(
      <ProveedorAvisos>
        <Disparador />
      </ProveedorAvisos>,
    );
    const usuario = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    await usuario.click(screen.getByRole("button", { name: "fallar" }));
    await usuario.click(screen.getByRole("button", { name: "lograr" }));
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.queryByText("Hecho")).not.toBeInTheDocument();
    expect(screen.getByText("No se pudo")).toBeInTheDocument();
    await usuario.click(screen.getByRole("button", { name: "Cerrar aviso" }));
    expect(screen.queryByText("No se pudo")).not.toBeInTheDocument();
  });

  it("al llenarse, salen antes las confirmaciones que los errores", async () => {
    render(
      <ProveedorAvisos>
        <Disparador />
      </ProveedorAvisos>,
    );
    const usuario = userEvent.setup();
    await usuario.click(screen.getByRole("button", { name: "fallar" }));
    for (let i = 0; i < 5; i += 1) {
      await usuario.click(screen.getByRole("button", { name: "lograr" }));
    }
    expect(screen.getByText("No se pudo")).toBeInTheDocument();
    expect(screen.getAllByText("Hecho")).toHaveLength(4);
  });
});

describe("Avisos con la pila llena de errores", () => {
  it("una confirmación y una información nuevas se ven y no sacan ningún error", async () => {
    render(
      <ProveedorAvisos>
        <Disparador />
      </ProveedorAvisos>,
    );
    const usuario = userEvent.setup();
    for (let i = 0; i < 4; i += 1) {
      await usuario.click(screen.getByRole("button", { name: "fallar" }));
    }
    await usuario.click(screen.getByRole("button", { name: "lograr" }));
    await usuario.click(screen.getByRole("button", { name: "lograr" }));
    expect(screen.getAllByText("No se pudo")).toHaveLength(4);
    expect(screen.getAllByText("Hecho")).toHaveLength(2);
  });

  it("con tres o más errores, las confirmaciones no se desplazan entre sí", async () => {
    render(
      <ProveedorAvisos>
        <Disparador />
      </ProveedorAvisos>,
    );
    const usuario = userEvent.setup();
    for (let i = 0; i < 4; i += 1) {
      await usuario.click(screen.getByRole("button", { name: "fallar" }));
    }
    for (let i = 0; i < 3; i += 1) {
      await usuario.click(screen.getByRole("button", { name: "lograr" }));
    }
    expect(screen.getAllByText("Hecho")).toHaveLength(3);
    expect(screen.getAllByText("No se pudo")).toHaveLength(4);
  });
});

describe("Descartar en solo lectura", () => {
  it("también se confirma", async () => {
    const servidor = instalarServidorFalso([borrador()]);
    const { cliente } = montar(`/estudio/${ID}`);
    const usuario = userEvent.setup();
    const texto = await screen.findByLabelText("Texto");
    await usuario.type(texto, " mío");
    servidor.poner({ ...enPlataforma(), id: ID });
    await act(() => cliente.invalidateQueries({ queryKey: claves.episodio(ID) }));
    await usuario.click(await screen.findByRole("button", { name: "Descartar mis cambios" }));
    const dialogo = await screen.findByRole("alertdialog", { name: "Descartar mis cambios" });
    expect((texto as HTMLTextAreaElement).value).toContain(" mío");
    await usuario.click(within(dialogo).getByRole("button", { name: "Descartar cambios" }));
    await waitFor(() => expect((texto as HTMLTextAreaElement).value).not.toContain(" mío"));
  });
});

describe("Navegación", () => {
  it("el título de la pestaña dice la pantalla y el episodio", () => {
    expect(tituloDe("/")).toBe("Panel · Centro de publicación");
    expect(tituloDe("/estudio/ep12")).toBe("ep12 · Estudio · Centro de publicación");
    expect(tituloDe("/estudio/%E0%A4%A")).toContain("Estudio");
  });

  it("al cambiar de sección cambia el título y el foco pasa al contenido", async () => {
    instalarServidorFalso([]);
    const { router } = montar("/");
    await screen.findByRole("heading", { level: 1, name: "Panel" });
    expect(document.title).toBe("Panel · Centro de publicación");
    expect(screen.getByRole("main")).not.toHaveFocus();
    expect(screen.getByRole("link", { name: "Saltar al contenido" })).toHaveAttribute(
      "href",
      "#contenido",
    );
    await act(() => router.navigate("/actividad"));
    await waitFor(() => expect(screen.getByRole("main")).toHaveFocus());
    expect(document.title).toBe("Actividad · Centro de publicación");
  });
});

describe("Formularios y estados vacíos", () => {
  it("Entrar deja ver la clave", async () => {
    const servidor = instalarServidorFalso([]);
    servidor.responder("GET /api/sesion", () => ({ cuerpo: { requerida: true, activa: false } }));
    montar("/entrar");
    const usuario = userEvent.setup();
    const campo = await screen.findByLabelText("Clave de acceso");
    expect(campo).toHaveAttribute("type", "password");
    await usuario.click(screen.getByRole("button", { name: "Mostrar clave" }));
    expect(campo).toHaveAttribute("type", "text");
  });

  it("Marcar a mano explica el enlace inválido al salir del campo", async () => {
    instalarServidorFalso([enPlataforma()]);
    montar(`/estudio/${ID}`);
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole("button", { name: "Más acciones" }));
    await usuario.click(await screen.findByRole("menuitem", { name: /Marcar YouTube a mano/ }));
    const dialogo = await screen.findByRole("alertdialog");
    await usuario.click(within(dialogo).getByLabelText("Publicado"));
    const enlace = within(dialogo).getByLabelText(/Enlace de la publicación/);
    await usuario.type(enlace, "youtube.com/x");
    expect(enlace).not.toHaveAttribute("aria-invalid");
    await usuario.tab();
    expect(enlace).toHaveAttribute("aria-invalid", "true");
    expect(within(dialogo).getByText(/no llevar espacios/)).toBeInTheDocument();
  });

  it("la búsqueda sin resultados ofrece limpiarla", async () => {
    instalarServidorFalso([borrador()]);
    montar(`/estudio/${ID}`);
    const usuario = userEvent.setup();
    const buscar = await screen.findByRole("searchbox", { name: "Buscar episodio" });
    await usuario.type(buscar, "nada de nada");
    await usuario.click(screen.getByRole("button", { name: "Limpiar búsqueda" }));
    expect(buscar).toHaveValue("");
  });

  it("el Panel sin coincidencias ofrece quitar los filtros", async () => {
    instalarServidorFalso([borrador()]);
    const { router } = montar("/?q=zzz");
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole("button", { name: "Quitar filtros" }));
    expect(router.state.location.search).toBe("");
  });

  it("un episodio inexistente conserva el encabezado de la página", async () => {
    instalarServidorFalso([borrador()]);
    montar("/estudio/no-existe");
    await screen.findByText("Ese episodio no existe");
    expect(screen.getByRole("heading", { level: 1, name: "Estudio" })).toBeInTheDocument();
  });
});
