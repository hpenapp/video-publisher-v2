import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { Evento } from "../../src/server/puertos/almacen.ts";
import { crearEpisodio } from "../apoyo/fabricas.ts";
import { instalarServidorFalso, montar, vistaDe } from "./apoyo.tsx";

const evento = (id: number, cambios: Partial<Evento> = {}): Evento => ({
  id,
  ts: "2030-01-09T18:00:00.000Z",
  evento: "edicion",
  origen: "v2",
  claveOrigen: null,
  actor: "local",
  episodioId: "ep01-prueba",
  red: null,
  datos: { cambios: ["youtube.texto"] },
  ...cambios,
});

async function abrir(ruta = "/actividad") {
  const pantalla = montar(ruta);
  await screen.findByRole("heading", { level: 1, name: "Actividad" });
  return { ...pantalla, usuario: userEvent.setup() };
}

describe("Actividad", () => {
  it("muestra frases en español, el origen v1/v2 y el detalle plegado", async () => {
    const servidor = instalarServidorFalso([vistaDe(crearEpisodio())]);
    servidor.responder("GET /api/bitacora", () => ({
      cuerpo: {
        eventos: [
          evento(3, { evento: "aprobacion", red: null }),
          evento(2, { evento: "subida-terminada", red: "youtube" }),
          evento(1, {
            evento: "publicado-manual",
            origen: "v1",
            actor: null,
            datos: { id: "ep01-prueba" },
          }),
        ],
        siguiente: null,
      },
    }));
    await abrir();
    expect(await screen.findByText("Se aprobó el episodio ep01-prueba")).toBeInTheDocument();
    expect(
      screen.getByText("Terminó una subida del episodio ep01-prueba en YouTube"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Evento «publicado-manual» de v1 del episodio ep01-prueba"),
    ).toBeInTheDocument();
    const lista = screen.getByRole("list", { name: "Eventos" });
    expect(within(lista).getAllByText("v2")).toHaveLength(2);
    expect(within(lista).getAllByText("v1")).toHaveLength(1);
    // El detalle está plegado y es JSON legible.
    const detalles = lista.querySelectorAll("details");
    expect(detalles).toHaveLength(3);
    for (const d of detalles) expect(d).not.toHaveAttribute("open");
    expect(within(lista).getAllByRole("link", { name: /Abrir ep01-prueba/ })[1]).toHaveAttribute(
      "href",
      "/estudio/ep01-prueba?red=youtube",
    );
  });

  it("el HTML malicioso de la bitácora se muestra como texto, nunca se interpreta", async () => {
    const malicioso = '<img src="x" onerror="alert(1)"><script>window.hackeado = true</script>';
    const servidor = instalarServidorFalso([vistaDe(crearEpisodio())]);
    servidor.responder("GET /api/bitacora", () => ({
      cuerpo: {
        eventos: [
          evento(1, {
            evento: malicioso,
            origen: "v1",
            actor: malicioso,
            episodioId: null,
            datos: { texto: malicioso },
          }),
        ],
        siguiente: null,
      },
    }));
    const { container } = await abrir();
    const lista = await screen.findByRole("list", { name: "Eventos" });
    // El texto aparece literal (frase y detalle) …
    expect(within(lista).getByText(/Evento «<img src="x"/u)).toBeInTheDocument();
    expect(lista.querySelector("pre")?.textContent).toContain(
      "<script>window.hackeado = true</script>",
    );
    // … y no se creó ningún elemento a partir de él.
    expect(container.querySelector('img[src="x"]')).toBeNull();
    expect(lista.querySelector("img")).toBeNull();
    expect(lista.querySelector("script")).toBeNull();
    expect((window as unknown as { hackeado?: boolean }).hackeado).toBeUndefined();
  });

  it("«Cargar más» pide la página siguiente con el cursor", async () => {
    const servidor = instalarServidorFalso([vistaDe(crearEpisodio())]);
    servidor.responder("GET /api/bitacora", ({ ruta }) =>
      ruta.includes("cursor=2")
        ? { cuerpo: { eventos: [evento(1, { evento: "creacion" })], siguiente: null } }
        : { cuerpo: { eventos: [evento(3), evento(2, { evento: "aprobacion" })], siguiente: 2 } },
    );
    const { usuario } = await abrir();
    await screen.findByRole("list", { name: "Eventos" });
    expect(screen.queryByText("Se creó el episodio ep01-prueba")).toBeNull();
    await usuario.click(screen.getByRole("button", { name: "Cargar más" }));
    expect(await screen.findByText("Se creó el episodio ep01-prueba")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Cargar más" })).toBeNull();
    expect(servidor.de("GET", "/api/bitacora").map((l) => l.ruta)).toEqual([
      "/api/bitacora?limite=50",
      "/api/bitacora?cursor=2&limite=50",
    ]);
  });

  it("los filtros viajan al servidor y a la URL", async () => {
    const servidor = instalarServidorFalso([vistaDe(crearEpisodio())]);
    servidor.responder("GET /api/bitacora", () => ({
      cuerpo: { eventos: [evento(1)], siguiente: null },
    }));
    const { usuario, router } = await abrir();
    await screen.findByRole("list", { name: "Eventos" });
    await usuario.selectOptions(await screen.findByLabelText("Episodio"), "ep01-prueba");
    await usuario.selectOptions(screen.getByLabelText("Tipo de evento"), "aprobacion");
    await waitFor(() =>
      expect(servidor.de("GET", "/api/bitacora").at(-1)?.ruta).toBe(
        "/api/bitacora?episodio=ep01-prueba&evento=aprobacion&limite=50",
      ),
    );
    expect(router.state.location.search).toBe("?episodio=ep01-prueba&evento=aprobacion");
    await usuario.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    await waitFor(() => expect(router.state.location.search).toBe(""));
  });

  it("sin eventos y con error muestra el estado correspondiente (con reintento)", async () => {
    const servidor = instalarServidorFalso([vistaDe(crearEpisodio())]);
    let intentos = 0;
    servidor.responder("GET /api/bitacora", () => {
      intentos += 1;
      return intentos === 1
        ? { estado: 503, cuerpo: { error: { codigo: "interno", mensaje: "Sin respuesta." } } }
        : { cuerpo: { eventos: [], siguiente: null } };
    });
    const { usuario } = await abrir();
    expect(await screen.findByText("Sin respuesta.")).toBeInTheDocument();
    await usuario.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByText("Sin actividad")).toBeInTheDocument();
  });
});
