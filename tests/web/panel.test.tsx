import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Episodio } from "../../src/compartido/tipos.ts";
import { AHORA, crearEpisodio, fechaRelativa } from "../apoyo/fabricas.ts";
import { instalarServidorFalso, montar, resumenDe, vistaDe } from "./apoyo.tsx";

/** El Panel usa el reloj del navegador: se fija a «ahora» de las fábricas (10 de enero de 2030). */
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AHORA);
});
afterEach(() => {
  vi.useRealTimers();
});

const episodio = (numero: number, cambios: Partial<Episodio> = {}) =>
  vistaDe(crearEpisodio({ numero, fechaHora: fechaRelativa(numero), ...cambios }));

const serie = (cantidad: number) => Array.from({ length: cantidad }, (_, i) => episodio(i + 1));

async function abrirPanel(ruta = "/") {
  const pantalla = montar(ruta);
  await screen.findByRole("heading", { level: 1, name: "Panel" });
  return { ...pantalla, usuario: userEvent.setup({ advanceTimers: vi.advanceTimersByTime }) };
}

const filasDeEpisodios = (contenedor: HTMLElement) =>
  contenedor.querySelectorAll("tbody tr[data-episodio]");

describe("Panel: contenido", () => {
  it("las tarjetas separan aprobados de borradores y no listan ceros", async () => {
    instalarServidorFalso([episodio(1), episodio(2)]);
    await abrirPanel();
    const tarjetas = await screen.findByRole("list", { name: "Estado por red" });
    expect(within(tarjetas).getAllByText("Borradores: 2")).toHaveLength(4);
    expect(within(tarjetas).queryByText(/Problemas:|Aprobados:|Programados:/)).toBeNull();
  });

  it("muestra la frase de situación, las 4 tarjetas por red, las alertas y la matriz", async () => {
    instalarServidorFalso([episodio(1), episodio(2), episodio(3)]);
    const { container } = await abrirPanel();
    expect(await screen.findByTestId("situacion")).toHaveTextContent(
      "Sin problemas · contenido hasta el 13 ene",
    );
    const tarjetas = screen.getByRole("list", { name: "Estado por red" });
    expect(within(tarjetas).getAllByRole("button")).toHaveLength(4);
    expect(
      within(tarjetas).getByRole("button", { name: /YouTube: 0 de 3 publicados/ }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 2, name: /Alertas/ })).toBeInTheDocument();
    const tabla = screen.getByRole("table");
    expect(
      within(tabla)
        .getAllByRole("columnheader")
        .map((c) => c.textContent),
    ).toEqual(["Episodio", "YouTube", "TikTok", "Instagram", "Facebook"]);
    expect(filasDeEpisodios(container)).toHaveLength(3);
  });

  it("sin episodios invita a sincronizar desde v1", async () => {
    instalarServidorFalso([]);
    montar("/");
    expect(await screen.findByText("Todavía no hay episodios")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Sincronizar desde v1" })).toHaveAttribute(
      "href",
      "/conexiones",
    );
  });

  it.each([1, 18, 50])("la matriz muestra %i episodios, uno por fila", async (cantidad) => {
    instalarServidorFalso(serie(cantidad));
    const { container } = await abrirPanel();
    await screen.findByRole("table");
    expect(filasDeEpisodios(container)).toHaveLength(cantidad);
    expect(screen.getByTestId("situacion")).toBeInTheDocument();
  });

  it("los días sin publicación salen como filas punteadas", async () => {
    // Episodios los días 1 y 4: hoy (día 0), 2 y 3 son huecos en las 4 redes.
    instalarServidorFalso([episodio(1), episodio(4)]);
    const { container } = await abrirPanel();
    await screen.findByRole("table");
    const huecos = [...container.querySelectorAll("tr[data-hueco]")].map((f) =>
      f.getAttribute("data-hueco"),
    );
    // Los días 12 y 13 son seguidos y de las mismas redes: una sola fila, con el tramo.
    expect(huecos).toEqual(["2030-01-10", "2030-01-12"]);
    const orden = [...container.querySelectorAll("tbody tr")].map(
      (f) => f.getAttribute("data-episodio") ?? `hueco ${f.getAttribute("data-hueco")}`,
    );
    expect(orden).toEqual(["hueco 2030-01-10", "ep01-prueba", "hueco 2030-01-12", "ep04-prueba"]);
    expect(
      within(container.querySelector("tr[data-hueco]") as HTMLElement).getAllByText(
        "Sin publicación",
      ),
    ).toHaveLength(4);
  });

  it("cada celda lleva a su episodio y su red", async () => {
    instalarServidorFalso(serie(3));
    const { router, usuario } = await abrirPanel();
    await usuario.click(
      await screen.findByRole("link", { name: /^ep03-prueba, TikTok: Borrador, 15:00$/ }),
    );
    await waitFor(() => expect(router.state.location.pathname).toBe("/estudio/ep03-prueba"));
    expect(router.state.location.search).toBe("?red=tiktok");
  });

  it("en móvil la matriz son tarjetas por episodio: sin tabla ni desplazamiento horizontal", async () => {
    vi.stubGlobal("matchMedia", (consulta: string) => ({
      matches: consulta.includes("max-width: 767px"),
      media: consulta,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    instalarServidorFalso(serie(3));
    const { container } = await abrirPanel();
    await screen.findByTestId("situacion");
    expect(screen.queryByRole("table")).toBeNull();
    const tarjetas = container.querySelectorAll("li[data-episodio]");
    expect(tarjetas).toHaveLength(3);
    // Cuatro insignias de estado por episodio.
    expect(tarjetas[0]?.querySelectorAll("[data-estado]")).toHaveLength(4);
  });
});

describe("Panel: filtros y URL", () => {
  it("pulsar una tarjeta filtra por esa red, los KPI siguen siendo globales y la URL lo guarda", async () => {
    instalarServidorFalso(serie(3));
    const { router, usuario, container } = await abrirPanel();
    await screen.findByRole("table");
    await usuario.click(
      screen.getByRole("button", { name: /^TikTok: 0 de 3 publicados\. Filtrar/ }),
    );
    await waitFor(() => expect(router.state.location.search).toBe("?red=tiktok"));
    const tabla = screen.getByRole("table");
    expect(
      within(tabla)
        .getAllByRole("columnheader")
        .map((c) => c.textContent),
    ).toEqual(["Episodio", "TikTok"]);
    // Los números de las otras redes no cambian.
    expect(screen.getByRole("button", { name: /^YouTube: 0 de 3 publicados/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^TikTok:.*Quitar filtro/ })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(filasDeEpisodios(container)).toHaveLength(3);

    await usuario.click(screen.getByRole("button", { name: /^TikTok:.*Quitar filtro/ }));
    await waitFor(() => expect(router.state.location.search).toBe(""));
  });

  it("estado y texto se guardan en la URL y «Limpiar filtros» los quita", async () => {
    instalarServidorFalso([
      episodio(1),
      episodio(2, { redes: { youtube: { estado: "aprobado", ultimoError: "Falló" } } } as never),
    ]);
    const { router, usuario, container } = await abrirPanel();
    await screen.findByRole("table");

    await usuario.selectOptions(screen.getByLabelText("Estado"), "fallo");
    await waitFor(() => expect(router.state.location.search).toBe("?estado=fallo"));
    expect(filasDeEpisodios(container)).toHaveLength(1);
    expect(container.querySelector("tr[data-hueco]")).toBeNull();

    await usuario.type(screen.getByLabelText("Buscar episodio"), "ep02");
    await waitFor(() => expect(router.state.location.search).toBe("?estado=fallo&q=ep02"));

    await usuario.click(screen.getByRole("button", { name: "Limpiar filtros" }));
    await waitFor(() => expect(router.state.location.search).toBe(""));
    expect(filasDeEpisodios(container)).toHaveLength(2);
  });

  it("al abrir una URL con filtros, se aplican", async () => {
    instalarServidorFalso(serie(4));
    const { container } = await abrirPanel("/?red=instagram&q=ep0");
    await screen.findByRole("table");
    expect(screen.getByLabelText("Red")).toHaveValue("instagram");
    expect(screen.getByLabelText("Buscar episodio")).toHaveValue("ep0");
    expect(filasDeEpisodios(container)).toHaveLength(4);
    expect(within(screen.getByRole("table")).getAllByRole("columnheader")).toHaveLength(2);
  });

  it("alterna entre Matriz y Calendario con la URL", async () => {
    instalarServidorFalso(serie(2));
    const { router, usuario } = await abrirPanel();
    await screen.findByRole("table");
    await usuario.click(screen.getByRole("button", { name: "Calendario" }));
    await waitFor(() => expect(router.state.location.search).toBe("?vista=calendario"));
    expect(
      await screen.findByRole("heading", { level: 2, name: "enero de 2030" }),
    ).toBeInTheDocument();
    await usuario.click(screen.getByRole("button", { name: "Matriz" }));
    await waitFor(() => expect(router.state.location.search).toBe(""));
  });
});

describe("Panel: calendario", () => {
  it("muestra los chips del mes con nombre accesible y navega al episodio y la red", async () => {
    instalarServidorFalso(serie(2));
    const { router, usuario } = await abrirPanel("/?vista=calendario");
    const chip = await screen.findByRole("link", {
      name: /^ep01-prueba, 15:00\. YouTube: Borrador; TikTok: Borrador; Instagram: Borrador; Facebook: Borrador$/,
    });
    await usuario.click(chip);
    await waitFor(() => expect(router.state.location.pathname).toBe("/estudio/ep01-prueba"));
    expect(router.state.location.search).toBe("?red=youtube");
  });

  it("‹ › y Hoy cambian el mes en la URL, incluido el cambio de año", async () => {
    instalarServidorFalso(serie(2));
    const { router, usuario } = await abrirPanel("/?vista=calendario&mes=2029-12");
    expect(
      await screen.findByRole("heading", { level: 2, name: "diciembre de 2029" }),
    ).toBeInTheDocument();
    await usuario.click(screen.getByRole("button", { name: "Mes siguiente" }));
    await waitFor(() => expect(router.state.location.search).toBe("?vista=calendario&mes=2030-01"));
    expect(screen.getByRole("heading", { level: 2, name: "enero de 2030" })).toBeInTheDocument();
    await usuario.click(screen.getByRole("button", { name: "Mes anterior" }));
    await usuario.click(screen.getByRole("button", { name: "Mes anterior" }));
    await waitFor(() => expect(router.state.location.search).toBe("?vista=calendario&mes=2029-11"));
    await usuario.click(screen.getByRole("button", { name: "Hoy" }));
    await waitFor(() => expect(router.state.location.search).toBe("?vista=calendario"));
    expect(screen.getByRole("heading", { level: 2, name: "enero de 2030" })).toBeInTheDocument();
  });

  it.each(["0000-01", "9999-12", "1999-12", "2101-01"])(
    "?mes=%s se ignora: muestra el mes actual y no se cuelga ni lanza",
    async (mes) => {
      instalarServidorFalso(serie(2));
      await abrirPanel(`/?vista=calendario&mes=${mes}`);
      expect(
        await screen.findByRole("heading", { level: 2, name: "enero de 2030" }),
      ).toBeInTheDocument();
    },
  );

  it("el botón «Mes siguiente» no pasa del último año admitido", async () => {
    instalarServidorFalso(serie(2));
    const { router, usuario } = await abrirPanel("/?vista=calendario&mes=2100-12");
    await screen.findByRole("heading", { level: 2, name: "diciembre de 2100" });
    await usuario.click(screen.getByRole("button", { name: "Mes siguiente" }));
    expect(router.state.location.search).toBe("?vista=calendario&mes=2100-12");
    expect(
      screen.getByRole("heading", { level: 2, name: "diciembre de 2100" }),
    ).toBeInTheDocument();
  });

  it("marca los días con hueco y el día de hoy", async () => {
    instalarServidorFalso([episodio(2)]);
    const { container } = await abrirPanel("/?vista=calendario");
    await screen.findByRole("heading", { level: 2, name: "enero de 2030" });
    const hoy = container.querySelector('td[data-dia="2030-01-10"]') as HTMLElement;
    expect(within(hoy).getByText("(hoy)")).toBeInTheDocument();
    expect(within(hoy).getByText(/Hay redes sin publicación el jue 10 ene/)).toBeInTheDocument();
    const conEpisodio = container.querySelector('td[data-dia="2030-01-12"]') as HTMLElement;
    expect(within(conEpisodio).queryByText(/Hay redes sin publicación/)).toBeNull();
  });

  it("en móvil agrupa los días seguidos sin publicación", async () => {
    vi.stubGlobal("matchMedia", (consulta: string) => ({
      matches: consulta.includes("max-width: 767px"),
      media: consulta,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    instalarServidorFalso([episodio(2)]);
    await abrirPanel("/?vista=calendario");
    const tramo = await screen.findAllByText(/^Del .+ al .+/);
    expect(tramo.length).toBeGreaterThan(0);
    expect(screen.getAllByText("Hay redes sin publicación").length).toBeLessThan(8);
  });

  it("un mes sin episodios en móvil muestra el vacío", async () => {
    vi.stubGlobal("matchMedia", (consulta: string) => ({
      matches: consulta.includes("max-width: 767px"),
      media: consulta,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    instalarServidorFalso(serie(2));
    await abrirPanel("/?vista=calendario&mes=2031-05");
    expect(await screen.findByText("Sin episodios este mes")).toBeInTheDocument();
  });
});

describe("Panel: alertas", () => {
  it("descartar una alerta de atención la quita; las críticas no se pueden descartar", async () => {
    const vistas = [
      episodio(1), // sale en < 48 h sin programar → atención
      episodio(9, {
        fechaHora: fechaRelativa(9),
        redes: { youtube: { estado: "aprobado", ultimoError: "Se cayó la subida." } },
      } as never), // fallo → crítica
    ];
    const descartadas = new Set<string>();
    const servidor = instalarServidorFalso(vistas);
    servidor.responder("GET /api/resumen", () => ({ cuerpo: resumenDe(vistas, { descartadas }) }));
    servidor.responder("POST /api/alertas/descartar", ({ cuerpo }) => {
      descartadas.add((cuerpo as { clave: string }).clave);
      return { estado: 204 };
    });
    const { usuario } = await abrirPanel();

    const seccion = await screen.findByRole("region", { name: "Alertas: críticas" });
    expect(within(seccion).queryByRole("button", { name: /Descartar/ })).toBeNull();
    expect(
      within(seccion).getByRole("link", { name: "Abrir ep09-prueba en YouTube" }),
    ).toHaveAttribute("href", "/estudio/ep09-prueba?red=youtube");

    const atencion = screen.getByRole("region", { name: "Alertas: atención" });
    expect(within(atencion).getAllByRole("button", { name: /^Descartar:/ })).toHaveLength(4);
    const descartar = within(atencion).getAllByRole("button", {
      name: /^Descartar:/,
    })[0] as HTMLElement;
    await usuario.click(descartar);
    await waitFor(() => expect(servidor.de("POST", "/alertas/descartar")).toHaveLength(1));
    const enviado = servidor.de("POST", "/alertas/descartar")[0]?.cuerpo as
      | { clave: string }
      | undefined;
    const clave = enviado?.clave ?? "";
    expect(clave).toMatch(/^proximo_sin_programar:ep01-prueba:/);
    // Sale de la lista: quedan 3 de las 4 alertas de ese episodio.
    await waitFor(() =>
      expect(
        within(screen.getByRole("region", { name: "Alertas: atención" })).getAllByRole("button", {
          name: /^Descartar:/,
        }),
      ).toHaveLength(3),
    );
    // La crítica sigue ahí.
    expect(screen.getByRole("region", { name: "Alertas: críticas" })).toBeInTheDocument();
  });

  it("un error al cargar se puede reintentar", async () => {
    const servidor = instalarServidorFalso(serie(2));
    let intentos = 0;
    servidor.responder("GET /api/resumen", () => {
      intentos += 1;
      return intentos === 1
        ? {
            estado: 503,
            cuerpo: { error: { codigo: "interno", mensaje: "No disponible por ahora." } },
          }
        : { cuerpo: resumenDe(serie(2)) };
    });
    // El encabezado «Panel» es el mismo en el estado de error.
    const { usuario } = await abrirPanel();
    expect(await screen.findByText("No disponible por ahora.")).toBeInTheDocument();
    await usuario.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(await screen.findByTestId("situacion")).toBeInTheDocument();
  });
});

describe("Panel: reprogramar", () => {
  const plan = (id: string) => ({
    cambios: [
      { id: "ep01-prueba", antes: fechaRelativa(1), despues: fechaRelativa(8), invalida: true },
      { id: "ep02-prueba", antes: fechaRelativa(2), despues: fechaRelativa(9), invalida: false },
    ],
    omitidos: [{ id: "ep03-prueba", motivo: "Ya hay algo en: YouTube." }],
    plan: id,
  });

  async function elegirDos() {
    const pantalla = await abrirPanel();
    await screen.findByRole("table");
    await pantalla.usuario.click(screen.getByRole("button", { name: "Reprogramar…" }));
    await pantalla.usuario.click(screen.getByLabelText("Elegir ep01-prueba"));
    await pantalla.usuario.click(screen.getByLabelText("Elegir ep02-prueba"));
    await pantalla.usuario.click(screen.getByRole("button", { name: "Reprogramar 2" }));
    return {
      ...pantalla,
      dialogo: await screen.findByRole("alertdialog", { name: "Reprogramar episodios" }),
    };
  }

  it("vista previa con antes/después, omitidos y aprobaciones que se pierden; luego aplica con el plan", async () => {
    const servidor = instalarServidorFalso(serie(3));
    servidor.responder("POST /api/reprogramar/simular", () => ({ cuerpo: plan("plan-1") }));
    servidor.responder("POST /api/reprogramar", () => ({ cuerpo: plan("plan-1") }));
    const { dialogo, usuario } = await elegirDos();

    const aplicar = within(dialogo).getByRole("button", { name: /^Aplicar/ });
    expect(aplicar).toBeDisabled();
    await usuario.click(within(dialogo).getByRole("button", { name: "Ver vista previa" }));

    expect(await within(dialogo).findByText("Pierde la aprobación")).toBeInTheDocument();
    expect(within(dialogo).getByText(/1 aprobación quedará sin efecto/)).toBeInTheDocument();
    expect(within(dialogo).getByText(/Ya hay algo en: YouTube\./)).toBeInTheDocument();
    expect(servidor.de("POST", "/reprogramar/simular")[0]?.cuerpo).toEqual({
      ids: ["ep01-prueba", "ep02-prueba"],
      modo: "desplazar",
      dias: 7,
    });

    await usuario.click(within(dialogo).getByRole("button", { name: "Aplicar a 2 episodios" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    const envios = servidor
      .de("POST", "/api/reprogramar")
      .filter((l) => !l.ruta.includes("simular"));
    expect(envios).toHaveLength(1);
    expect(envios[0]?.cuerpo).toEqual({
      ids: ["ep01-prueba", "ep02-prueba"],
      modo: "desplazar",
      dias: 7,
      plan: "plan-1",
    });
  });

  it("cambiar lo escrito invalida la vista previa: no se puede aplicar un plan viejo", async () => {
    const servidor = instalarServidorFalso(serie(3));
    servidor.responder("POST /api/reprogramar/simular", () => ({ cuerpo: plan("plan-1") }));
    const { dialogo, usuario } = await elegirDos();
    await usuario.click(within(dialogo).getByRole("button", { name: "Ver vista previa" }));
    const aplicar = await within(dialogo).findByRole("button", { name: "Aplicar a 2 episodios" });
    expect(aplicar).toBeEnabled();
    await usuario.clear(within(dialogo).getByLabelText("Días a mover"));
    await usuario.type(within(dialogo).getByLabelText("Días a mover"), "3");
    expect(within(dialogo).queryByText("Pierde la aprobación")).toBeNull();
    expect(within(dialogo).getByRole("button", { name: /^Aplicar/ })).toBeDisabled();
  });

  it("con un plan obsoleto (409) recalcula la vista previa y pide confirmar de nuevo con el plan nuevo", async () => {
    const servidor = instalarServidorFalso(serie(3));
    let simulaciones = 0;
    servidor.responder("POST /api/reprogramar/simular", () => {
      simulaciones += 1;
      return { cuerpo: plan(simulaciones === 1 ? "plan-1" : "plan-2") };
    });
    let envios = 0;
    servidor.responder("POST /api/reprogramar", ({ cuerpo }) => {
      envios += 1;
      const enviado = cuerpo as { plan: string };
      return envios === 1
        ? {
            estado: 409,
            cuerpo: {
              error: {
                codigo: "plan_obsoleto",
                mensaje: "Los datos cambiaron; vuelve a revisar el plan.",
              },
            },
          }
        : { cuerpo: plan(enviado.plan) };
    });
    const { dialogo, usuario } = await elegirDos();
    await usuario.click(within(dialogo).getByRole("button", { name: "Ver vista previa" }));
    await usuario.click(
      await within(dialogo).findByRole("button", { name: "Aplicar a 2 episodios" }),
    );

    expect(
      await within(dialogo).findByText(/Los datos cambiaron mientras revisabas/),
    ).toBeInTheDocument();
    expect(simulaciones).toBe(2);
    // Sigue abierto y listo para confirmar el plan nuevo.
    await usuario.click(within(dialogo).getByRole("button", { name: "Aplicar a 2 episodios" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    const enviados = servidor
      .de("POST", "/api/reprogramar")
      .filter((l) => !l.ruta.includes("simular"));
    expect(enviados.map((l) => (l.cuerpo as { plan: string }).plan)).toEqual(["plan-1", "plan-2"]);
  });

  it("la secuencia envía inicio, hora y cada cuántos días; una fecha pasada se muestra como error", async () => {
    const servidor = instalarServidorFalso(serie(3));
    servidor.responder("POST /api/reprogramar/simular", () => ({
      estado: 400,
      cuerpo: {
        error: {
          codigo: "datos_invalidos",
          mensaje: "No se reprogramó nada: quedarían en el pasado ep01-prueba.",
        },
      },
    }));
    const { dialogo, usuario } = await elegirDos();
    await usuario.click(within(dialogo).getByLabelText(/Una secuencia nueva/));
    await usuario.type(within(dialogo).getByLabelText("Primer día"), "2020-01-01");
    await usuario.click(within(dialogo).getByRole("button", { name: "Ver vista previa" }));
    expect(await within(dialogo).findByText(/quedarían en el pasado/)).toBeInTheDocument();
    expect(servidor.de("POST", "/reprogramar/simular")[0]?.cuerpo).toEqual({
      ids: ["ep01-prueba", "ep02-prueba"],
      modo: "secuencia",
      inicio: "2020-01-01",
      hora: "15:00",
      cadaDias: 1,
    });
    expect(within(dialogo).getByRole("button", { name: /^Aplicar/ })).toBeDisabled();
  });

  it("doble clic en aplicar envía una sola petición", async () => {
    const servidor = instalarServidorFalso(serie(3));
    servidor.responder("POST /api/reprogramar/simular", () => ({ cuerpo: plan("plan-1") }));
    let liberar: () => void = () => {};
    const espera = new Promise<void>((resolver) => {
      liberar = resolver;
    });
    servidor.responder("POST /api/reprogramar", async () => {
      await espera;
      return { cuerpo: plan("plan-1") };
    });
    const { dialogo, usuario } = await elegirDos();
    await usuario.click(within(dialogo).getByRole("button", { name: "Ver vista previa" }));
    const aplicar = await within(dialogo).findByRole("button", { name: "Aplicar a 2 episodios" });
    // Dos clics en el mismo instante, sin repintar entre ellos: solo la barrera síncrona los frena.
    act(() => {
      aplicar.click();
      aplicar.click();
    });
    await act(async () => {
      liberar();
    });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(
      servidor.de("POST", "/api/reprogramar").filter((l) => !l.ruta.includes("simular")),
    ).toHaveLength(1);
  });
});
