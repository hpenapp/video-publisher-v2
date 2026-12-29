import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { DialogoReprogramar } from "../../src/web/panel/DialogoReprogramar.tsx";
import { ProveedorAvisos } from "../../src/web/ui/Avisos.tsx";
import { instalarServidorFalso } from "./apoyo.tsx";

const plan = {
  cambios: [
    {
      id: "ep01-a",
      antes: "2030-01-12T21:00:00.000Z",
      despues: "2030-01-19T21:00:00.000Z",
      invalida: false,
    },
  ],
  omitidos: [],
  plan: "plan-1",
};

describe("DialogoReprogramar: la vista previa solo vale para lo que se calculó", () => {
  it("si cambia la selección con el diálogo abierto, la vista previa deja de valer y no se puede aplicar", async () => {
    const servidor = instalarServidorFalso([]);
    servidor.responder("POST /api/reprogramar/simular", () => ({ cuerpo: plan }));
    const cliente = new QueryClient();
    const montar = (ids: string[]) => (
      <QueryClientProvider client={cliente}>
        <ProveedorAvisos>
          <DialogoReprogramar ids={ids} abierto onCerrar={() => {}} onAplicado={() => {}} />
        </ProveedorAvisos>
      </QueryClientProvider>
    );
    const { rerender } = render(montar(["ep01-a"]));
    const dialogo = await screen.findByRole("alertdialog", { name: "Reprogramar episodios" });
    await userEvent.click(within(dialogo).getByRole("button", { name: "Ver vista previa" }));
    const aplicar = await within(dialogo).findByRole("button", { name: "Aplicar a 1 episodio" });
    expect(aplicar).toBeEnabled();

    rerender(montar(["ep01-a", "ep02-b"]));
    await waitFor(() =>
      expect(within(dialogo).getByRole("button", { name: /^Aplicar/ })).toBeDisabled(),
    );
    expect(
      servidor.de("POST", "/api/reprogramar").filter((l) => !l.ruta.includes("simular")),
    ).toHaveLength(0);
  });
});
