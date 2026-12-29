import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { Trabajo } from "../../src/server/puertos/almacen.ts";
import { crearEpisodio, fechaRelativa } from "../apoyo/fabricas.ts";
import { instalarServidorFalso, montar, vistaDe } from "./apoyo.tsx";

const trabajo = (id: string, cambios: Partial<Trabajo> = {}): Trabajo => ({
  id,
  peticionId: "p",
  peticionHash: "h",
  episodioId: "ep01-prueba",
  red: "youtube",
  ciclo: 1,
  idempotencyKey: "k",
  huella: "a".repeat(64),
  inmediato: false,
  estado: "en_curso",
  puntoSinRetorno: false,
  idRemoto: null,
  bytesEnviados: 50,
  bytesTotal: 200,
  error: null,
  creadoEn: "2030-01-10T18:00:00Z",
  iniciadoEn: "2030-01-10T18:00:01Z",
  terminadoEn: null,
  ...cambios,
});

describe("Centro de notificaciones", () => {
  it("la campana suma subidas en curso y alertas; el panel las separa y muestra lo reciente", async () => {
    const vista = vistaDe(
      crearEpisodio({
        numero: 1,
        fechaHora: fechaRelativa(1),
        redes: { youtube: { estado: "aprobado", ultimoError: "Se cayó." } },
      }),
    );
    const servidor = instalarServidorFalso([vista]);
    servidor.responder("GET /api/trabajos", () => ({
      cuerpo: {
        trabajos: [
          trabajo("t1", { red: "tiktok" }),
          trabajo("t2", { estado: "exito", terminadoEn: "2030-01-10T17:00:00Z", red: "facebook" }),
        ],
      },
    }));
    const usuario = userEvent.setup();
    montar("/estudio/ep01-prueba");
    const campana = await screen.findByRole("button", { name: /^Notificaciones: \d+ pendientes$/ });
    // 1 subida en curso + 1 fallo crítico + 4 «sale pronto y no está programado» = 6.
    expect(campana.getAttribute("aria-label")).toBe("Notificaciones: 6 pendientes");
    expect(screen.getByTestId("total-notificaciones")).toHaveTextContent("6");

    await usuario.click(campana);
    const centro = await screen.findByRole("dialog", { name: "Centro de notificaciones" });
    const enCurso = within(centro).getByRole("region", { name: "En curso" });
    expect(within(enCurso).getByText("ep01-prueba · TikTok")).toBeInTheDocument();
    expect(within(enCurso).getByText("25 %")).toBeInTheDocument();
    expect(
      within(centro).getByRole("progressbar", { name: "Avance de ep01-prueba en TikTok" }),
    ).toHaveAttribute("value", "25");
    expect(
      within(within(centro).getByRole("region", { name: "Alertas" })).getByText("La subida falló"),
    ).toBeInTheDocument();
    expect(
      within(within(centro).getByRole("region", { name: "Recientes" })).getByText(
        "ep01-prueba · Facebook",
      ),
    ).toBeInTheDocument();
  });

  it("anuncia con aria-live cada subida que termina mientras la app está abierta, y no el pasado", async () => {
    const servidor = instalarServidorFalso([vistaDe(crearEpisodio({ numero: 1 }))]);
    let trabajos: Trabajo[] = [
      trabajo("viejo", { red: "facebook", estado: "exito", terminadoEn: "2030-01-09T10:00:00Z" }),
      trabajo("t1"),
    ];
    servidor.responder("GET /api/trabajos", () => ({ cuerpo: { trabajos } }));
    const { cliente } = montar("/estudio/ep01-prueba");
    await screen.findByRole("button", { name: /Notificaciones/ });
    await waitFor(() => expect(servidor.de("GET", "/api/trabajos").length).toBeGreaterThan(0));
    // El que ya había terminado antes de abrir no se anuncia.
    expect(screen.queryByText(/Subida terminada/)).toBeNull();

    trabajos = [
      trabajo("viejo", { red: "facebook", estado: "exito", terminadoEn: "2030-01-09T10:00:00Z" }),
      trabajo("t1", { estado: "exito", terminadoEn: "2030-01-10T18:05:00Z" }),
    ];
    await act(async () => {
      await cliente.invalidateQueries({ queryKey: ["trabajos"] });
    });
    const aviso = await screen.findByText("Subida terminada: ep01-prueba en YouTube.");
    expect(aviso.closest("[aria-live]")).toHaveAttribute("aria-live", "polite");
    expect(screen.queryByText(/Facebook\./)).toBeNull();

    // Un fallo también se anuncia.
    trabajos = [
      trabajo("t2", { red: "tiktok", estado: "fallido", terminadoEn: "2030-01-10T18:06:00Z" }),
      ...trabajos,
    ];
    await act(async () => {
      await cliente.invalidateQueries({ queryKey: ["trabajos"] });
    });
    expect(await screen.findByText("Falló la subida: ep01-prueba en TikTok.")).toBeInTheDocument();
  });

  it("sin nada pendiente la campana no lleva número", async () => {
    instalarServidorFalso([vistaDe(crearEpisodio({ numero: 1, fechaHora: fechaRelativa(20) }))]);
    montar("/estudio/ep01-prueba");
    expect(await screen.findByRole("button", { name: "Notificaciones" })).toBeInTheDocument();
    expect(screen.queryByTestId("total-notificaciones")).toBeNull();
  });
});
