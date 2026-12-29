import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { crearEpisodio } from "../apoyo/fabricas.ts";
import { instalarServidorFalso, montar, vistaDe } from "./apoyo.tsx";

describe("Respaldo ante excepciones de render", () => {
  it("una excepción al pintar el Panel muestra la pantalla de error dentro del marco, sin detalle técnico", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const servidor = instalarServidorFalso([vistaDe(crearEpisodio())]);
    // Datos con forma inesperada: la página lanza al pintar.
    servidor.responder("GET /api/episodios", () => ({ cuerpo: { episodios: [{ id: "x" }] } }));
    montar("/");
    expect(
      await screen.findByRole("heading", { level: 1, name: "Algo salió mal en esta pantalla" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Volver al Panel" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("button", { name: "Recargar" })).toBeInTheDocument();
    // El marco sigue ahí: la navegación funciona.
    expect(screen.getAllByRole("navigation", { name: "Principal" }).length).toBeGreaterThan(0);
    expect(screen.queryByText(/TypeError|undefined|Cannot read/)).toBeNull();
  });
});
