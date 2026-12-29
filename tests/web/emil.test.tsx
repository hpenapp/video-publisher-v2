/** Comportamientos de la revisión con las skills de Emil Kowalski (`docs/revision-emil.md`). */
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { Boton } from "../../src/web/ui/Boton.tsx";
import { aplicarTema } from "../../src/web/ui/Tema.tsx";
import { borrador, instalarServidorFalso, montar } from "./apoyo.tsx";

describe("Botón cargando", () => {
  it("sin icono conserva el texto (invisible) para no cambiar de ancho ni de nombre", () => {
    render(<Boton cargando={true}>Cargar más</Boton>);
    const boton = screen.getByRole("button", { name: "Cargar más" });
    expect(boton).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("Cargar más")).toHaveClass("opacity-0");
  });

  it("con icono, el indicador lo sustituye y el texto sigue a la vista", () => {
    render(
      <Boton cargando={true} icono={<span data-testid="icono" />}>
        Guardar
      </Boton>,
    );
    expect(screen.queryByTestId("icono")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar" })).not.toContainHTML("opacity-0");
  });
});

describe("Color de la barra del navegador", () => {
  const metas = () =>
    [...document.querySelectorAll('meta[name="theme-color"]')].map((m) =>
      m.getAttribute("content"),
    );

  afterEach(() => {
    aplicarTema("sistema");
    for (const meta of document.querySelectorAll('meta[name="theme-color"]')) meta.remove();
  });

  it("sigue al tema elegido y vuelve al del sistema", () => {
    for (const esquema of ["light", "dark"]) {
      const meta = document.createElement("meta");
      meta.name = "theme-color";
      meta.setAttribute("media", `(prefers-color-scheme: ${esquema})`);
      document.head.append(meta);
    }
    aplicarTema("oscuro");
    expect(metas()).toEqual(["#14161a", "#14161a"]);
    aplicarTema("claro");
    expect(metas()).toEqual(["#ffffff", "#ffffff"]);
    aplicarTema("sistema");
    expect(metas()).toEqual(["#ffffff", "#14161a"]);
  });
});

describe("Banda del modo", () => {
  afterEach(() => localStorage.removeItem("vp:alto-banda"));

  it("reserva el alto de la visita anterior mientras no se sabe el modo", async () => {
    localStorage.setItem("vp:alto-banda", "45");
    instalarServidorFalso([borrador()]);
    montar("/");
    expect(screen.getByTestId("hueco-banda")).toHaveStyle({ height: "45px" });
    await screen.findByRole("note");
    expect(screen.queryByTestId("hueco-banda")).not.toBeInTheDocument();
  });
});
