/** Comportamientos de la revisión con Impeccable (`docs/revision-impeccable.md`). */
import { onlineManager, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { RouterProvider } from "react-router";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { crearClienteDeConsultas } from "../../src/web/api/clienteConsultas.ts";
import { nombreDeActor } from "../../src/web/paginas/frasesBitacora.ts";
import { crearRouterEnMemoria } from "../../src/web/rutas.tsx";
import { borrador, instalarServidorFalso, montar } from "./apoyo.tsx";

const fallo = {
  estado: 500,
  cuerpo: { error: { codigo: "interno", mensaje: "Fallo del servidor." } },
};

describe("Un refresco fallido no borra lo que ya se veía", () => {
  it("el Panel conserva los episodios, avisa y deja reintentar", async () => {
    const servidor = instalarServidorFalso([borrador()]);
    const { cliente } = montar("/");
    await screen.findByTestId("situacion");

    servidor.responder("GET /api/resumen", () => fallo);
    await cliente.refetchQueries({ queryKey: ["resumen"] });

    expect(await screen.findByText(/se muestran los últimos datos/)).toBeInTheDocument();
    expect(screen.getByTestId("situacion")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });

  it("Actividad conserva los eventos si falla «Cargar más»", async () => {
    const servidor = instalarServidorFalso([borrador()]);
    let pedidas = 0;
    servidor.responder("GET /api/bitacora", () => {
      pedidas += 1;
      return pedidas === 1
        ? {
            cuerpo: {
              eventos: [
                {
                  id: 2,
                  ts: "2030-01-01T10:00:00-06:00",
                  origen: "v2",
                  evento: "edicion",
                  actor: "local",
                  episodioId: "ep01-prueba",
                  red: null,
                  datos: {},
                },
              ],
              siguiente: 1,
            },
          }
        : fallo;
    });
    montar("/actividad");
    await userEvent.click(await screen.findByRole("button", { name: "Cargar más" }));

    expect(await screen.findByText(/se muestran los últimos datos/)).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Eventos" })).toBeInTheDocument();
    expect(screen.getByText("Por esta computadora")).toBeInTheDocument();
  });
});

describe("Servidor caído", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("se dice en el marco aunque haya datos en pantalla", async () => {
    instalarServidorFalso([borrador()]);
    const { cliente } = montar("/");
    await screen.findByTestId("situacion");
    expect(screen.queryByText(/Sin conexión con el servidor/)).not.toBeInTheDocument();

    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("red")));
    await cliente.refetchQueries({ queryKey: ["trabajos"], exact: true });

    expect(await screen.findByText(/lo que ves puede estar desactualizado/)).toBeInTheDocument();
    expect(screen.getByTestId("situacion")).toBeInTheDocument();

    // Los refrescos que fallan por lo mismo no repiten el mensaje en la página.
    await cliente.refetchQueries({ queryKey: ["resumen"] });
    expect(screen.queryByText(/se muestran los últimos datos/)).not.toBeInTheDocument();
    expect(screen.getByTestId("situacion")).toBeInTheDocument();
  });
});

describe("Sin red en el dispositivo", () => {
  afterEach(() => {
    onlineManager.setOnline(true);
    vi.unstubAllGlobals();
  });

  it("las consultas de la app no se pausan: la banda sale igual", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new TypeError("red")));
    onlineManager.setOnline(false);
    const cliente = crearClienteDeConsultas();
    onTestFinished(() => cliente.clear());
    render(
      <QueryClientProvider client={cliente}>
        <RouterProvider router={crearRouterEnMemoria(["/"])} />
      </QueryClientProvider>,
    );

    expect(
      await screen.findByText(/lo que ves puede estar desactualizado/, {}, { timeout: 8000 }),
    ).toBeInTheDocument();
  }, 10_000);
});

describe("Sincronizar desde v1", () => {
  it("un refresco fallido conserva la vista previa y deja reintentar", async () => {
    const servidor = instalarServidorFalso([borrador()]);
    servidor.responder("GET /api/conexiones", () => ({
      cuerpo: {
        redes: [],
        zernio: {
          estado: "falta",
          variable: { nombre: "ZERNIO_API_KEY", presente: false },
          cuentas: [],
          instrucciones: [],
          notas: [],
        },
      },
    }));
    servidor.responder("GET /api/importacion", () => ({
      cuerpo: {
        digest: "d1",
        nuevos: ["ep20-nuevo"],
        actualizados: [],
        sinCambios: [],
        conflictos: [],
        avisos: [],
        eventosNuevos: 0,
      },
    }));
    montar("/conexiones");
    await screen.findByText("ep20-nuevo", { exact: false });

    servidor.responder("GET /api/importacion", () => fallo);
    await userEvent.click(screen.getByRole("button", { name: "Volver a revisar" }));

    expect(await screen.findByText(/se muestran los últimos datos/)).toBeInTheDocument();
    expect(screen.getByText("ep20-nuevo", { exact: false })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Reintentar" })).toBeInTheDocument();
  });
});

describe("Textos claros", () => {
  afterEach(() => localStorage.clear());

  it("los actores internos se dicen en palabras; los de v1 quedan igual", () => {
    expect(nombreDeActor("trabajador")).toBe("la cola de subidas");
    expect(nombreDeActor("lan")).toBe("la red local");
    expect(nombreDeActor("maria")).toBe("maria");
  });

  it("el borrador recuperable dice de cuándo es", async () => {
    const episodio = borrador();
    const redes = Object.fromEntries(
      ["youtube", "tiktok", "instagram", "facebook"].map((red) => [
        red,
        { titulo: "", texto: "otro texto", hashtags: "", fechaHora: "" },
      ]),
    );
    localStorage.setItem(
      `vp:borrador:${episodio.id}`,
      JSON.stringify({
        version: 1,
        guardadoEn: "2030-01-01T18:00:00.000Z",
        valores: {
          fechaHora: "",
          madeForKids: true,
          aiDisclosure: true,
          video: "v.mp4",
          portada: "",
          redes,
        },
      }),
    );
    instalarServidorFalso([episodio]);
    montar(`/estudio/${episodio.id}`);

    const aviso = await screen.findByText(/borrador sin guardar de la última vez \(1 ene 2030/);
    expect(aviso.textContent).toMatch(/12:00\sp\.\s?m\.\)\.$/);
  });
});
