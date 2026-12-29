/** Pruebas de los hallazgos de `docs/revision-pfd.md`. */
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { frase } from "../../src/web/paginas/frasesBitacora.ts";
import { etiquetaTramo } from "../../src/web/panel/Matriz.tsx";
import { aprobado, borrador, instalarServidorFalso, montar } from "./apoyo.tsx";

const ID = "ep01-prueba";
const RUTA = `/estudio/${ID}`;

const simulacion = {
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
      pendientesManuales: [],
    },
  },
};

function conModo(modoPublicacion: "real" | "desactivada", modo = "independiente") {
  const servidor = instalarServidorFalso([aprobado()]);
  servidor.responder("GET /api/config", () => ({
    cuerpo: { modoPublicacion, modo, zona: "America/Mexico_City" },
  }));
  servidor.responder(`POST /api/episodios/${ID}/simular`, () => ({ cuerpo: simulacion }));
  return servidor;
}

async function abrirEstudio() {
  montar(RUTA);
  await screen.findByLabelText("Texto");
  return userEvent.setup();
}

async function elegirYouTube() {
  const usuario = await abrirEstudio();
  await usuario.click(screen.getByRole("button", { name: "Programar / Subir" }));
  const dialogo = await screen.findByRole("alertdialog");
  await usuario.click(within(dialogo).getByLabelText("YouTube"));
  await within(dialogo).findByText("Aprobación vigente");
  return dialogo;
}

describe("modos sin simulador", () => {
  it("en real no hay «(simulado)», «Se programaría» ni aviso, y la frase termina sin punto doble", async () => {
    conModo("real");
    const dialogo = await elegirYouTube();
    expect(within(dialogo).getByRole("button", { name: "Subir a YouTube" })).toBeInTheDocument();
    expect(dialogo).not.toHaveTextContent(/simulado|simulador|Se programaría/i);
    expect(dialogo).toHaveTextContent("Se programa en la plataforma");
    expect(dialogo.textContent).not.toContain("..");
  });

  it("desactivada usa el condicional y no se hace pasar por simulador", async () => {
    conModo("desactivada");
    const dialogo = await elegirYouTube();
    expect(dialogo).toHaveTextContent("Se programaría en la plataforma");
    expect(dialogo).toHaveTextContent("(desactivada)");
    expect(dialogo).not.toHaveTextContent(/simulado|Modo simulador/);
  });

  it("en real con convivencia el botón de la banda dice el modo y con quién", async () => {
    conModo("real", "convivencia");
    montar("/");
    expect(
      await screen.findByRole("button", { name: "Publicación real · con v1" }),
    ).toBeInTheDocument();
  });
});

describe("Estudio", () => {
  it("«Simular» aparece deshabilitado en un borrador y dice por qué", async () => {
    instalarServidorFalso([borrador()]);
    const usuario = await abrirEstudio();
    await usuario.click(screen.getByRole("button", { name: "Más acciones" }));
    const simular = await screen.findByRole("menuitem", { name: /Simular/ });
    expect(simular).toHaveAttribute("aria-disabled", "true");
    expect(simular).toHaveTextContent("Aprueba primero");
    // Se puede enfocar con el teclado y elegirlo no hace nada: el menú sigue abierto.
    await usuario.keyboard("{Home}");
    expect(simular).toHaveFocus();
    await usuario.keyboard("{Enter}");
    expect(simular).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("«Marcar a mano» no trae ningún estado elegido", async () => {
    instalarServidorFalso([aprobado()]);
    const usuario = await abrirEstudio();
    await usuario.click(screen.getByRole("button", { name: "Más acciones" }));
    await usuario.click(await screen.findByRole("menuitem", { name: /Marcar YouTube a mano/ }));
    const dialogo = await screen.findByRole("alertdialog", { name: "Marcar YouTube" });
    for (const opcion of within(dialogo).getAllByRole("radio")) expect(opcion).not.toBeChecked();
    const confirmar = within(dialogo).getByRole("button", { name: "Marcar" });
    expect(confirmar).toBeDisabled();
    await usuario.click(within(dialogo).getByLabelText("Programado"));
    expect(confirmar).toHaveTextContent("Marcar como programado");
    expect(confirmar).toBeEnabled();
  });

  it("el estado de la red sale una sola vez, junto a su pestaña, y hay leyenda", async () => {
    instalarServidorFalso([borrador()]);
    await abrirEstudio();
    const cabecera = screen.getByRole("heading", { level: 1 }).parentElement;
    expect(cabecera?.querySelector("[data-estado]")).toBeNull();
    const leyenda = screen.getByRole("list", { name: "Leyenda" });
    expect(leyenda).toHaveTextContent("Borrador");
  });

  it("el diálogo de salida no pinta un cuerpo vacío", async () => {
    instalarServidorFalso([borrador()]);
    const usuario = await abrirEstudio();
    await usuario.type(screen.getByLabelText("Texto"), " más");
    await usuario.click(screen.getAllByRole("link", { name: "Panel" })[0] as HTMLElement);
    const dialogo = await screen.findByRole("alertdialog");
    expect(dialogo.querySelector(".overflow-y-auto")).toBeNull();
    // Sin cuerpo, los botones no añaden un segundo borde bajo el de la cabecera.
    expect(dialogo.lastElementChild?.className).not.toContain("border-t");
  });
});

describe("Entrar, Actividad y Panel", () => {
  it("Entrar no muestra navegación ni campana, sí el nombre de la app", async () => {
    const servidor = instalarServidorFalso([]);
    servidor.responder("GET /api/sesion", () => ({ cuerpo: { requerida: true, activa: false } }));
    montar("/entrar");
    await screen.findByLabelText("Clave de acceso");
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByRole("button", { name: /Notificaciones/ })).toBeNull();
    expect(screen.getByText("Centro de publicación")).toBeInTheDocument();
  });

  it("un evento de v1 con nombre conocido no enseña la clave interna", () => {
    const evento = { evento: "creacion", origen: "v1" as const, episodioId: null, red: null };
    expect(frase(evento)).toBe("Se creó el episodio");
  });

  it("el hueco que no es de este año lo dice", async () => {
    instalarServidorFalso([borrador({ fechaHora: "2099-01-10T15:00:00-06:00" })]);
    montar("/");
    await waitFor(() =>
      expect(screen.getAllByText(/20\d\d – .* 20\d\d \(/).length).toBeGreaterThan(0),
    );
  });

  it("un hueco de un solo día de otro año dice el año", () => {
    expect(etiquetaTramo("2099-01-10", "2099-01-10")).toMatch(/10 ene 2099$/);
  });

  it("la leyenda del calendario solo explica lo que se ve del mes y de la red", async () => {
    const episodio = borrador({ fechaHora: "2030-01-15T15:00:00-06:00" });
    episodio.redes.tiktok = { ...episodio.redes.tiktok, estadoVisible: "publicado" };
    instalarServidorFalso([episodio]);
    montar("/?vista=calendario&mes=2030-01&red=youtube");
    const leyenda = await screen.findByRole("list", { name: "Leyenda" });
    expect(leyenda).toHaveTextContent("Borrador");
    expect(leyenda).not.toHaveTextContent("Publicado");
  });

  it("las tarjetas llevan el color de cada tramo junto a su cifra", async () => {
    instalarServidorFalso([borrador()]);
    montar("/");
    const tarjetas = await screen.findByRole("list", { name: "Estado por red" });
    expect(tarjetas.querySelectorAll("span[style*='--borrador'].size-2").length).toBeGreaterThan(0);
  });
});
