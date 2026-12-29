import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { metricasVacias } from "../../src/compartido/metricas.ts";
import type {
  MejoresHorasRed,
  Metricas,
  PanelMetricas,
  RedMetricas,
} from "../../src/web/api/tipos.ts";
import { enPlataforma, instalarServidorFalso, montar } from "./apoyo.tsx";

const miles = (n: number) => new Intl.NumberFormat("es-MX").format(n);
const m = (cambios: Partial<Metricas>): Metricas => ({ ...metricasVacias(), ...cambios });

const serie = (valores: number[]) =>
  valores.map((vistas, i) => ({
    dia: `2030-01-${String(4 + i).padStart(2, "0")}`,
    vistas,
    meGusta: Math.floor(vistas / 10),
    comentarios: 1,
    compartidos: 2,
  }));

function red(nombre: RedMetricas["red"], cambios: Partial<RedMetricas> = {}): RedMetricas {
  return {
    red: nombre,
    publicadas: 0,
    medidas: 0,
    estado: "sin_datos",
    mensaje: null,
    excluidas: 0,
    total: metricasVacias(),
    ganancia: metricasVacias(),
    serie: serie([0, 0, 0]),
    ...cambios,
  };
}

const panel = (cambios: Partial<PanelMetricas> = {}, dias: 7 | 30 | 90 = 30): PanelMetricas => ({
  dias,
  desde: "2030-01-04",
  hasta: "2030-01-10",
  redes: [
    red("youtube", {
      publicadas: 2,
      estado: "sin_permiso",
      mensaje: "YouTube no dejó leer las estadísticas con este permiso.",
    }),
    red("tiktok", { publicadas: 1 }),
    red("instagram", {
      publicadas: 3,
      medidas: 3,
      estado: "ok",
      total: m({ vistas: 1500, meGusta: 150, comentarios: 12, compartidos: 20 }),
      ganancia: m({ vistas: 400, meGusta: 40, comentarios: 3, compartidos: 5 }),
      serie: serie([1100, 1200, 1500]),
    }),
    red("facebook"),
  ],
  episodios: [
    {
      episodioId: "ep02-prueba",
      numero: 2,
      redes: [
        {
          red: "instagram",
          estado: "ok",
          mensaje: null,
          leidoEn: "2030-01-10T16:00:00.000Z",
          metricas: m({ vistas: 900, meGusta: 90, comentarios: 6, compartidos: 9 }),
        },
        {
          red: "youtube",
          estado: "sin_permiso",
          mensaje: "Sin permiso de lectura.",
          leidoEn: null,
          metricas: null,
        },
      ],
      mejorRed: null,
    },
    {
      episodioId: "ep01-prueba",
      numero: 1,
      redes: [
        {
          red: "instagram",
          estado: "ok",
          mensaje: null,
          leidoEn: "2030-01-09T16:00:00.000Z",
          metricas: m({ vistas: 600, meGusta: 60, comentarios: 6, compartidos: 11 }),
        },
        { red: "tiktok", estado: "sin_datos", mensaje: null, leidoEn: null, metricas: null },
      ],
      mejorRed: "instagram",
    },
  ],
  ...cambios,
});

const horas = (cambios: Partial<MejoresHorasRed> = {}): MejoresHorasRed[] =>
  (["youtube", "tiktok", "instagram", "facebook"] as const).map((nombre) => ({
    red: nombre,
    medidas: 3,
    minimo: 10,
    estado: "insuficiente",
    propias: [],
    zernio: null,
    coinciden: false,
    ...(nombre === "instagram" ? cambios : {}),
  }));

async function abrir(
  ruta = "/analytics",
  cuerpo: PanelMetricas = panel(),
  mejores: MejoresHorasRed[] = horas(),
) {
  const servidor = instalarServidorFalso([]);
  servidor.responder("GET /api/metricas/mejores-horas", () => ({ cuerpo: { redes: mejores } }));
  servidor.responder("GET /api/metricas", ({ ruta: r }) => ({
    cuerpo: { ...cuerpo, dias: Number(new URL(r, "http://x").searchParams.get("dias") ?? 30) },
  }));
  const pantalla = montar(ruta);
  await screen.findByRole("heading", { level: 1, name: "Analytics" });
  return { servidor, ...pantalla, usuario: userEvent.setup() };
}

describe("Analytics", () => {
  it("muestra la ganancia del rango, el acumulado y una tendencia con nombre accesible", async () => {
    await abrir();
    const resumen = await screen.findByRole("list", { name: "Resumen de los últimos 30 días" });
    const vistas = within(resumen).getByText("Vistas").closest("li") as HTMLElement;
    expect(within(vistas).getByText("+400")).toBeInTheDocument();
    expect(within(vistas).getByText(`Acumulado: ${miles(1500)}`)).toBeInTheDocument();
    expect(
      within(vistas).getByRole("img", {
        name: new RegExp(`Vistas, acumulado: ${miles(1100)} .* y ${miles(1500)} hoy`),
      }),
    ).toBeInTheDocument();
    expect(within(resumen).getByText("+40")).toBeInTheDocument();
  });

  it("distingue «sin permiso», «sin datos todavía» y «sin publicaciones» por red", async () => {
    await abrir();
    const estado = await screen.findByRole("list", { name: "Estado de las métricas por red" });
    const item = (nombre: string) => within(estado).getByText(nombre).closest("li");
    expect(item("YouTube")).toHaveTextContent("Sin permiso: YouTube no dejó leer");
    expect(item("TikTok")).toHaveTextContent("Sin datos todavía");
    expect(item("Instagram")).toHaveTextContent("3 de 3 publicaciones medidas");
    expect(item("Facebook")).toHaveTextContent("Sin publicaciones todavía");
  });

  it("tabla por episodio con la mejor red, el «sin permiso» y los episodios más nuevos primero", async () => {
    await abrir();
    const tabla = await screen.findByRole("table", { name: "Métricas por episodio y red" });
    const filas = within(tabla).getAllByRole("row").slice(1);
    expect(filas[0]).toHaveTextContent("ep02-prueba");
    expect(filas[0]).toHaveTextContent("900 vistas");
    expect(filas[0]).toHaveTextContent("Sin permiso: Sin permiso de lectura.");
    expect(filas[1]).toHaveTextContent("ep01-prueba");
    expect(filas[1]).toHaveTextContent("Sin datos todavía.");
    expect(within(filas[1] as HTMLElement).getAllByText("Instagram").length).toBeGreaterThan(0);
    expect(within(filas[1] as HTMLElement).getByText("mejor")).toBeInTheDocument();
  });

  it("cambiar el rango y la red vuelve a pedir y filtra", async () => {
    const { servidor, usuario } = await abrir();
    await screen.findByRole("list", { name: "Resumen de los últimos 30 días" });
    await usuario.selectOptions(screen.getByLabelText("Rango"), "7");
    await screen.findByRole("list", { name: "Resumen de los últimos 7 días" });
    expect(servidor.de("GET", "/api/metricas?dias=7")).toHaveLength(1);
    await usuario.selectOptions(screen.getByLabelText("Red"), "youtube");
    expect(await screen.findByText("Sin datos todavía")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: /Resumen de los últimos/ })).toBeNull();
  });

  it("sin ninguna publicación explica qué falta, sin mostrar ceros", async () => {
    await abrir(
      "/analytics",
      panel({
        redes: panel().redes.map((r) => red(r.red)),
        episodios: [],
      }),
    );
    expect(await screen.findByText("Todavía no hay publicaciones que medir")).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("Mejores horas: con pocos datos dice «datos insuficientes» y no recomienda", async () => {
    await abrir();
    const bloque = (await screen.findByRole("heading", { name: "Mejores horas" })).closest(
      "section",
    ) as HTMLElement;
    await waitFor(() =>
      expect(within(bloque).getAllByText(/Datos insuficientes: 3 de 10/)).toHaveLength(4),
    );
    expect(within(bloque).queryByRole("listitem", { name: /\d\d:00/ })).toBeNull();
    expect(within(bloque).queryByText(/\d\d:00/)).toBeNull();
  });

  it("Mejores horas: con datos suficientes lista las franjas y el contraste con Zernio", async () => {
    await abrir(
      "/analytics",
      panel(),
      horas({
        estado: "suficiente",
        medidas: 12,
        propias: [
          { dia: 1, hora: 19, promedio: 100, publicaciones: 6 },
          { dia: 2, hora: 10, promedio: 10, publicaciones: 6 },
        ],
        zernio: [{ dia: 1, hora: 19, promedio: 50, publicaciones: 4 }],
        coinciden: true,
      }),
    );
    await screen.findByRole("heading", { name: "Mejores horas" });
    // Una vez entre las franjas propias y otra entre las de Zernio.
    expect(await screen.findAllByText("martes 19:00")).toHaveLength(2);
    expect(screen.getByText("miércoles 10:00")).toBeInTheDocument();
    expect(screen.getByText("Según Zernio (coincide con tus datos)")).toBeInTheDocument();
  });

  describe("Actualizar métricas", () => {
    const responder = (
      servidor: Awaited<ReturnType<typeof abrir>>["servidor"],
      cuerpo: unknown,
      estado = 200,
    ) => servidor.responder("POST /api/metricas/actualizar", () => ({ estado, cuerpo }));

    it.each([
      [{ lecturas: 0, modo: "desactivada" }, "Publicación desactivada: no se consultan las redes."],
      [{ lecturas: 0, modo: "simulador" }, "Sin publicaciones que consultar."],
      [{ lecturas: 1, modo: "simulador" }, "Se consultó 1 publicación."],
      [{ lecturas: 5, modo: "real" }, "Se consultaron 5 publicaciones."],
    ])("con %o dice «%s»", async (resultado, texto) => {
      const { servidor, usuario } = await abrir();
      responder(servidor, resultado);
      await usuario.click(screen.getByRole("button", { name: "Actualizar métricas" }));
      expect(await screen.findByRole("status")).toHaveTextContent(texto);
      expect(servidor.de("POST", "/api/metricas/actualizar")[0]?.cuerpo).toEqual({});
    });

    it("con una red elegida la manda en el cuerpo y vuelve a pedir el panel", async () => {
      const { servidor, usuario } = await abrir("/analytics?red=youtube");
      responder(servidor, { lecturas: 1, modo: "simulador" });
      const antes = servidor.de("GET", "/api/metricas?dias=30").length;
      await usuario.click(screen.getByRole("button", { name: "Actualizar métricas" }));
      await screen.findByText("Se consultó 1 publicación.");
      expect(servidor.de("POST", "/api/metricas/actualizar")[0]?.cuerpo).toEqual({
        red: "youtube",
      });
      await waitFor(() =>
        expect(servidor.de("GET", "/api/metricas?dias=30").length).toBeGreaterThan(antes),
      );
    });

    it("muestra el error de la API", async () => {
      const { servidor, usuario } = await abrir();
      responder(servidor, { error: { codigo: "interno", mensaje: "No se pudo actualizar." } }, 500);
      await usuario.click(screen.getByRole("button", { name: "Actualizar métricas" }));
      expect(await screen.findByText("No se pudo actualizar.")).toBeInTheDocument();
    });

    it("un doble clic rápido envía una sola petición", async () => {
      const { servidor, usuario } = await abrir();
      servidor.responder("POST /api/metricas/actualizar", async () => {
        await new Promise((res) => setTimeout(res, 30));
        return { cuerpo: { lecturas: 2, modo: "simulador" } };
      });
      await usuario.dblClick(screen.getByRole("button", { name: "Actualizar métricas" }));
      await screen.findByText("Se consultaron 2 publicaciones.");
      expect(servidor.de("POST", "/api/metricas/actualizar")).toHaveLength(1);
    });
  });

  it("aparece en la navegación", async () => {
    await abrir();
    const enlaces = screen.getAllByRole("link", { name: "Analytics" });
    expect(enlaces.length).toBeGreaterThan(0);
    expect(enlaces[0]).toHaveAttribute("href", "/analytics");
  });
});

describe("Estudio: hora sugerida", () => {
  it("junto a la fecha de Instagram con Zernio y suficientes datos; no cambia el valor", async () => {
    const servidor = instalarServidorFalso([enPlataforma("youtube", ["instagram", "tiktok"])]);
    servidor.responder("GET /api/metricas/mejores-horas", () => ({
      cuerpo: {
        redes: horas({
          estado: "suficiente",
          medidas: 12,
          propias: [{ dia: 1, hora: 19, promedio: 100, publicaciones: 6 }],
        }),
      },
    }));
    montar("/estudio/ep01-prueba");
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole("tab", { name: /Instagram/ }));
    const campo = await screen.findByLabelText("Fecha de programación en Zernio (opcional)");
    expect(await screen.findByText(/Sugerido: martes 19:00\./)).toBeInTheDocument();
    expect(campo).toHaveValue("");
  });

  it("con datos insuficientes no sugiere nada", async () => {
    instalarServidorFalso([enPlataforma("youtube", ["instagram", "tiktok"])]);
    montar("/estudio/ep01-prueba");
    const usuario = userEvent.setup();
    await usuario.click(await screen.findByRole("tab", { name: /Instagram/ }));
    await screen.findByLabelText("Fecha de programación en Zernio (opcional)");
    expect(screen.queryByText(/Sugerido:/)).toBeNull();
  });
});

describe("Vincular externos", () => {
  const post = (id: string, cambios: Record<string, unknown> = {}) => ({
    id,
    red: "instagram",
    platformPostId: null,
    url: `https://www.instagram.com/reel/${id}/`,
    texto: `Texto del post ${id}`,
    publicadoEn: "2030-01-09T16:00:00.000Z",
    ...cambios,
  });
  const pendiente = (cambios: Record<string, unknown> = {}) => ({
    episodioId: "ep02-prueba",
    numero: 2,
    red: "instagram",
    fechaEfectiva: "2030-01-09T16:00:00.000Z",
    urlActual: null,
    textoEpisodio: "Texto del episodio dos",
    sugerencia: { postId: "p2", motivo: "fecha_y_texto", confianza: "alta" },
    ...cambios,
  });
  const vista = (cambios: Record<string, unknown> = {}) => ({
    modo: "real",
    disponible: true,
    pendientes: [pendiente()],
    posts: { instagram: [post("p1"), post("p2")], tiktok: [] },
    errores: {},
    ...cambios,
  });

  async function abrirDialogo(cuerpo: unknown = vista()) {
    const pantalla = await abrir();
    pantalla.servidor.responder("GET /api/metricas/externos", () => ({ cuerpo }));
    await pantalla.usuario.click(screen.getByRole("button", { name: "Vincular externos" }));
    return pantalla;
  }

  it("no pide los externos hasta abrir el diálogo", async () => {
    const { servidor } = await abrir();
    expect(servidor.de("GET", "/api/metricas/externos")).toHaveLength(0);
  });

  it("preselecciona la sugerencia y vincula con un clic, con el payload exacto", async () => {
    const { servidor, usuario } = await abrirDialogo();
    const dialogo = await screen.findByRole("alertdialog", {
      name: "Vincular publicaciones externas",
    });
    expect(await within(dialogo).findByText("Sugerido por fecha y texto")).toBeInTheDocument();
    const selector = within(dialogo).getByLabelText("Publicación en Instagram");
    expect(selector).toHaveValue("p2");
    expect(within(dialogo).getByRole("link", { name: "Ver publicación" })).toHaveAttribute(
      "href",
      "https://www.instagram.com/reel/p2/",
    );
    servidor.responder("POST /api/metricas/externos/vincular", () => ({
      cuerpo: {
        episodioId: "ep02-prueba",
        red: "instagram",
        idRemoto: "p2",
        url: null,
        lecturas: 3,
      },
    }));
    await usuario.click(within(dialogo).getByRole("button", { name: "Vincular" }));
    await waitFor(() =>
      expect(within(dialogo).getByRole("status", { name: "" })).toBeInTheDocument(),
    );
    expect(servidor.de("POST", "/api/metricas/externos/vincular")).toHaveLength(1);
    expect(servidor.de("POST", "/api/metricas/externos/vincular")[0]?.cuerpo).toEqual({
      episodioId: "ep02-prueba",
      red: "instagram",
      idRemoto: "p2",
      url: "https://www.instagram.com/reel/p2/",
    });
    expect(await within(dialogo).findByText(/ya hay métricas/)).toBeInTheDocument();
  });

  it("un doble clic solo vincula una vez", async () => {
    const { servidor, usuario } = await abrirDialogo();
    const dialogo = await screen.findByRole("alertdialog");
    const boton = await within(dialogo).findByRole("button", { name: "Vincular" });
    await usuario.dblClick(boton);
    await within(dialogo).findByText(/Vinculado/);
    expect(servidor.de("POST", "/api/metricas/externos/vincular")).toHaveLength(1);
  });

  it("«Sincronizar con Zernio» lo pide y vuelve a leer la lista", async () => {
    const { servidor, usuario } = await abrirDialogo();
    const dialogo = await screen.findByRole("alertdialog");
    await within(dialogo).findByText("Sugerido por fecha y texto");
    await usuario.click(within(dialogo).getByRole("button", { name: "Sincronizar con Zernio" }));
    expect(await within(dialogo).findByText(/Sincronización pedida/)).toBeInTheDocument();
    expect(servidor.de("POST", "/api/metricas/externos/sincronizar")).toHaveLength(1);
    await waitFor(() =>
      expect(servidor.de("GET", "/api/metricas/externos").length).toBeGreaterThanOrEqual(2),
    );
  });

  it("sin Zernio disponible lo explica", async () => {
    await abrirDialogo(vista({ disponible: false, pendientes: [], modo: "simulador" }));
    expect(
      await screen.findByText(/modo de publicación real y la clave de Zernio/),
    ).toBeInTheDocument();
    expect(screen.getByText("ZERNIO_API_KEY").tagName).toBe("CODE");
    expect(screen.getByRole("alertdialog").textContent).not.toContain("`");
  });

  it("vincular no relee los externos y retira el post de las demás filas", async () => {
    const otra = pendiente({ episodioId: "ep03-prueba", numero: 3, sugerencia: null });
    const { servidor, usuario } = await abrirDialogo(vista({ pendientes: [pendiente(), otra] }));
    const dialogo = await screen.findByRole("alertdialog");
    await within(dialogo).findByText("Sugerido por fecha y texto");
    const selectores = () => within(dialogo).getAllByLabelText("Publicación en Instagram");
    await usuario.selectOptions(selectores()[1] as HTMLElement, "p2");
    servidor.responder("POST /api/metricas/externos/vincular", () => ({
      cuerpo: {
        episodioId: "ep02-prueba",
        red: "instagram",
        idRemoto: "p2",
        url: null,
        lecturas: 1,
      },
    }));
    const botones = () => within(dialogo).getAllByRole("button", { name: "Vincular" });
    await usuario.click(botones()[0] as HTMLElement);
    expect(await within(dialogo).findByRole("status")).toHaveTextContent(/Vinculado/);

    const [propio, ajeno] = selectores() as [HTMLElement, HTMLElement];
    await waitFor(() =>
      expect(within(ajeno).queryByRole("option", { name: /Texto del post p2/ })).toBeNull(),
    );
    expect(ajeno).toHaveValue("");
    expect(botones()[1]).toBeDisabled();
    expect(propio).toHaveValue("p2");
    expect(propio).toBeDisabled();
    expect(botones()[0]).toBeDisabled();
    expect(servidor.de("GET", "/api/metricas/externos")).toHaveLength(1);

    // Al reabrir, el episodio vinculado ya no figura como pendiente y tampoco se relee.
    await usuario.click(within(dialogo).getByRole("button", { name: "Cerrar" }));
    await usuario.click(screen.getByRole("button", { name: "Vincular externos" }));
    const reabierto = await screen.findByRole("alertdialog");
    expect(await within(reabierto).findByText(/Episodio 3/)).toBeInTheDocument();
    expect(within(reabierto).queryByText(/Episodio 2/)).toBeNull();
    expect(servidor.de("GET", "/api/metricas/externos")).toHaveLength(1);
  });

  it("sin pendientes muestra el estado vacío y los errores por red", async () => {
    await abrirDialogo(vista({ pendientes: [], errores: { tiktok: "Zernio no respondió" } }));
    expect(await screen.findByText("No hay nada por vincular")).toBeInTheDocument();
    expect(screen.getByText(/TikTok: Zernio no respondió/)).toBeInTheDocument();
  });

  it("nunca enlaza una URL que no sea http(s)", async () => {
    await abrirDialogo(
      vista({
        posts: { instagram: [post("p2", { url: "javascript:alert(1)" })], tiktok: [] },
      }),
    );
    const dialogo = await screen.findByRole("alertdialog");
    await within(dialogo).findByLabelText("Publicación en Instagram");
    expect(within(dialogo).queryByRole("link")).toBeNull();
  });

  it("sin posts de esa red sugiere sincronizar", async () => {
    await abrirDialogo(vista({ posts: { instagram: [], tiktok: [] } }));
    expect(
      await screen.findByText(/No hay publicaciones de Instagram disponibles/),
    ).toBeInTheDocument();
  });
});
