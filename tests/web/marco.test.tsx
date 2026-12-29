import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { instalarServidorFalso, montar } from "./apoyo.tsx";

describe("Cabecera compacta", () => {
  it("la banda del modo se resume en un botón que despliega el texto completo", async () => {
    instalarServidorFalso([]);
    montar("/");
    const usuario = userEvent.setup();
    const resumen = await screen.findByRole("button", { name: "Modo simulador" });
    expect(resumen).toHaveAttribute("aria-expanded", "false");
    const detalle = screen.getByText(/las subidas son de mentira/).parentElement;
    expect(detalle).toHaveClass("sr-only");
    await usuario.click(resumen);
    expect(resumen).toHaveAttribute("aria-expanded", "true");
    expect(detalle).not.toHaveClass("sr-only");
  });

  it("el menú «Cambiar tema» aplica el tema elegido", async () => {
    instalarServidorFalso([]);
    montar("/");
    const usuario = userEvent.setup();
    await usuario.click(screen.getByRole("button", { name: "Cambiar tema" }));
    await usuario.click(await screen.findByRole("menuitemradio", { name: "Oscuro" }));
    expect(document.documentElement).toHaveAttribute("data-tema", "oscuro");
    // El elegido lleva marca, no solo color.
    await usuario.click(screen.getByRole("button", { name: "Cambiar tema" }));
    const elegido = await screen.findByRole("menuitemradio", { name: "Oscuro" });
    expect(elegido.querySelectorAll("svg")).toHaveLength(2);
    await usuario.keyboard("{Escape}");
    document.documentElement.removeAttribute("data-tema");
    localStorage.clear();
  });
});
