import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { Conexion, ConexionZernio } from "../../src/server/casos/conexiones.ts";
import { crearEpisodio } from "../apoyo/fabricas.ts";
import { instalarServidorFalso, montar, vistaDe } from "./apoyo.tsx";

const conexion = (red: Conexion["red"], cambios: Partial<Conexion> = {}): Conexion => ({
  red,
  estado: "listo",
  variables: [{ nombre: "YOUTUBE_CLIENT_ID", presente: true, obligatoria: true }],
  instrucciones: ["Paso uno.", "Paso dos."],
  notas: ["Una limitación real."],
  comprobacion: null,
  ...cambios,
});

const REDES_FALSAS: Conexion[] = [
  conexion("youtube", {
    estado: "listo",
    variables: [
      { nombre: "YOUTUBE_CLIENT_ID", presente: true, obligatoria: true },
      { nombre: "YOUTUBE_CLIENT_SECRET", presente: true, obligatoria: true },
    ],
  }),
  conexion("tiktok", {
    estado: "parcial",
    variables: [
      { nombre: "TIKTOK_CLIENT_KEY", presente: true, obligatoria: true },
      { nombre: "TIKTOK_CLIENT_SECRET", presente: false, obligatoria: true },
    ],
  }),
  conexion("instagram", {
    estado: "falta",
    variables: [{ nombre: "META_IG_USER_ID", presente: false, obligatoria: true }],
  }),
  conexion("facebook", {
    estado: "listo",
    variables: [{ nombre: "META_GRAPH_VERSION", presente: false, obligatoria: false }],
    comprobacion: { ok: false, mensaje: "Token vencido." },
  }),
];

const ZERNIO_SIN_CLAVE: ConexionZernio = {
  estado: "falta",
  variable: { nombre: "ZERNIO_API_KEY", presente: false },
  cuentas: [],
  instrucciones: ["Crea una cuenta en zernio.com."],
  notas: ["Los videos pasan por Zernio (un tercero)."],
};

const ZERNIO_LISTA: ConexionZernio = {
  ...ZERNIO_SIN_CLAVE,
  estado: "listo",
  variable: { nombre: "ZERNIO_API_KEY", presente: true },
};

const PLAN = {
  digest: "d1",
  nuevos: ["ep20-nuevo"],
  actualizados: [{ episodioId: "ep01-prueba", red: "youtube" }, { episodioId: "ep02-prueba" }],
  sinCambios: ["ep03-prueba"],
  conflictos: [{ episodioId: "ep04-prueba", red: "tiktok", motivo: "v1 y v2 cambiaron distinto." }],
  avisos: ["La última línea de la bitácora de v1 está incompleta: se omite."],
  eventosNuevos: 4,
};

function preparar() {
  const servidor = instalarServidorFalso([
    vistaDe(crearEpisodio({ numero: 1 })),
    vistaDe(crearEpisodio({ numero: 2 })),
  ]);
  servidor.responder("GET /api/conexiones", () => ({
    cuerpo: { redes: REDES_FALSAS, zernio: ZERNIO_SIN_CLAVE },
  }));
  servidor.responder("GET /api/importacion", () => ({ cuerpo: PLAN }));
  return servidor;
}

async function abrir() {
  const pantalla = montar("/conexiones");
  await screen.findByRole("heading", { level: 1, name: "Conexiones" });
  return { ...pantalla, usuario: userEvent.setup() };
}

describe("Conexiones: redes", () => {
  it("una tarjeta por red en los tres estados, con las variables solo por nombre", async () => {
    preparar();
    await abrir();
    const youtube = await screen.findByRole("region", { name: "YouTube" });
    const tiktok = screen.getByRole("region", { name: "TikTok" });
    const instagram = screen.getByRole("region", { name: "Instagram" });
    expect(within(youtube).getByText("Listo")).toBeInTheDocument();
    expect(within(tiktok).getByText("Parcial")).toBeInTheDocument();
    expect(within(instagram).getByText("Sin configurar")).toBeInTheDocument();

    // ✓/✗ con texto, nunca solo color; nombre y obligatoriedad, jamás un valor.
    expect(within(tiktok).getByText("TIKTOK_CLIENT_KEY").closest("li")).toHaveTextContent(
      "presente · obligatoria",
    );
    expect(within(tiktok).getByText("TIKTOK_CLIENT_SECRET").closest("li")).toHaveTextContent(
      "falta · obligatoria",
    );
    const facebook = screen.getByRole("region", { name: "Facebook" });
    expect(within(facebook).getByText("META_GRAPH_VERSION").closest("li")).toHaveTextContent(
      "falta · opcional",
    );
    expect(
      within(facebook).getByText(/No pasó la comprobación: Token vencido\./),
    ).toBeInTheDocument();

    // Instrucciones paso a paso y límites reales; plegadas fuera del modo real.
    expect(within(instagram).getByText("Paso uno.")).toBeInTheDocument();
    expect(within(instagram).getByText("Una limitación real.")).toBeInTheDocument();
    expect(instagram.querySelector("details")).not.toHaveAttribute("open");
    expect(youtube.querySelector("details")).not.toHaveAttribute("open");
  });

  it("fuera del modo real no hay «Comprobar», se explica una vez y el tono es neutro", async () => {
    preparar();
    await abrir();
    const instagram = await screen.findByRole("region", { name: "Instagram" });
    expect(within(instagram).getByText("Sin configurar")).toBeInTheDocument();
    expect(within(instagram).queryByText("Falta")).toBeNull();
    expect(instagram.querySelector("details")).not.toHaveAttribute("open");
    expect(screen.queryByRole("button", { name: /^Comprobar/ })).toBeNull();
    expect(
      screen.getAllByText(/solo se comprueban contra la plataforma en modo real/),
    ).toHaveLength(1);
    const corte = screen.getByRole("heading", { level: 2, name: "Corte definitivo" });
    expect(within(corte).getByRole("button")).toHaveAttribute("aria-expanded", "false");
  });

  it("en modo real, «Comprobar» pide la comprobación y muestra el resultado", async () => {
    const servidor = preparar();
    servidor.responder("GET /api/config", () => ({
      cuerpo: { modoPublicacion: "real", modo: "independiente", zona: "America/Mexico_City" },
    }));
    servidor.responder("POST /api/conexiones/comprobar", () => ({
      cuerpo: {
        zernio: ZERNIO_SIN_CLAVE,
        redes: REDES_FALSAS.map((c) =>
          c.red === "youtube"
            ? { ...c, comprobacion: { ok: true, mensaje: "Canal encontrado." } }
            : c,
        ),
      },
    }));
    const { usuario } = await abrir();
    const youtube = await screen.findByRole("region", { name: "YouTube" });
    expect(
      screen.getByRole("region", { name: "Instagram" }).querySelector("details"),
    ).toHaveAttribute("open");
    const boton = within(youtube).getByRole("button", { name: "Comprobar YouTube" });
    await waitFor(() => expect(boton).toBeEnabled());
    await usuario.click(boton);
    expect(await within(youtube).findByText(/Comprobada: Canal encontrado\./)).toBeInTheDocument();
    expect(servidor.de("POST", "/conexiones/comprobar")[0]?.cuerpo).toEqual({});
  });

  it("muestra las instrucciones del corte por terminal", async () => {
    preparar();
    await abrir();
    expect(
      await screen.findByText("npm run corte -- --confirmar CORTE-DEFINITIVO"),
    ).toBeInTheDocument();
  });
});

describe("Conexiones: Zernio", () => {
  it("sin clave: «Sin configurar», solo el nombre de la variable y cómo conectarla", async () => {
    preparar();
    await abrir();
    const zernio = await screen.findByRole("region", { name: /Zernio/ });
    expect(within(zernio).getByText("Sin configurar")).toBeInTheDocument();
    expect(within(zernio).getByText("ZERNIO_API_KEY")).toBeInTheDocument();
    expect(within(zernio).getByText("falta")).toBeInTheDocument();
    expect(within(zernio).getByText(/Instagram usa la API de Meta/)).toBeInTheDocument();
    expect(zernio.querySelector("details")).toHaveAttribute("open");
    expect(
      within(zernio).getByText("Los videos pasan por Zernio (un tercero)."),
    ).toBeInTheDocument();
  });

  it("con clave y en real: «Comprobar» muestra las cuentas detectadas y lo que falta", async () => {
    const servidor = preparar();
    servidor.responder("GET /api/config", () => ({
      cuerpo: { modoPublicacion: "real", modo: "independiente", zona: "America/Mexico_City" },
    }));
    servidor.responder("GET /api/conexiones", () => ({
      cuerpo: { redes: REDES_FALSAS, zernio: ZERNIO_LISTA },
    }));
    servidor.responder("POST /api/conexiones/comprobar", () => ({
      cuerpo: {
        redes: REDES_FALSAS,
        zernio: {
          ...ZERNIO_LISTA,
          cuentas: [
            { red: "instagram", ok: true, mensaje: "Zernio: Instagram conectada (@ig)." },
            { red: "tiktok", ok: false, mensaje: "Falta conectar TikTok en Zernio." },
          ],
        },
      },
    }));
    const { usuario } = await abrir();
    const zernio = await screen.findByRole("region", { name: /Zernio/ });
    expect(within(zernio).getByText("Conectada")).toBeInTheDocument();
    expect(within(zernio).getByText(/Pulsa «Comprobar»/)).toBeInTheDocument();
    const boton = await screen.findByRole("button", { name: "Comprobar YouTube" });
    await waitFor(() => expect(boton).toBeEnabled());
    await usuario.click(boton);
    const cuentas = await within(zernio).findByRole("list", {
      name: "Cuentas detectadas en Zernio",
    });
    expect(within(cuentas).getByText("Zernio: Instagram conectada (@ig).")).toBeInTheDocument();
    expect(within(cuentas).getByText("Falta conectar TikTok en Zernio.")).toBeInTheDocument();
  });
});

describe("Conexiones: sincronización desde v1", () => {
  it("muestra la vista previa con conflictos y avisos, y confirma antes de aplicar", async () => {
    const servidor = preparar();
    servidor.responder("POST /api/importacion", () => ({ cuerpo: { ...PLAN, aplicado: true } }));
    const { usuario } = await abrir();
    const seccion = await screen.findByRole("region", { name: "Sincronizar desde v1" });
    expect(await within(seccion).findByText("ep20-nuevo")).toBeInTheDocument();
    expect(within(seccion).getByText(/ep04-prueba · TikTok/)).toBeInTheDocument();
    expect(within(seccion).getByText(/v1 y v2 cambiaron distinto/)).toBeInTheDocument();
    expect(within(seccion).getByText(/incompleta/)).toBeInTheDocument();
    expect(servidor.de("POST", "/api/importacion")).toHaveLength(0);

    await usuario.click(within(seccion).getByRole("button", { name: "Sincronizar" }));
    const dialogo = await screen.findByRole("alertdialog", { name: "Sincronizar desde v1" });
    await waitFor(() =>
      expect(within(dialogo).getByRole("button", { name: "Cancelar" })).toHaveFocus(),
    );
    expect(servidor.de("POST", "/api/importacion")).toHaveLength(0);
    await usuario.click(within(dialogo).getByRole("button", { name: "Sincronizar ahora" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(servidor.de("POST", "/api/importacion")[0]?.cuerpo).toEqual({ digest: "d1" });
  });

  it("con un plan obsoleto (409) muestra la vista previa nueva y pide confirmar de nuevo", async () => {
    const servidor = preparar();
    let lecturas = 0;
    servidor.responder("GET /api/importacion", () => {
      lecturas += 1;
      return { cuerpo: { ...PLAN, digest: lecturas === 1 ? "d1" : "d2" } };
    });
    let envios = 0;
    servidor.responder("POST /api/importacion", ({ cuerpo }) => {
      envios += 1;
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
        : { cuerpo: { ...PLAN, digest: (cuerpo as { digest: string }).digest, aplicado: true } };
    });
    const { usuario } = await abrir();
    const seccion = await screen.findByRole("region", { name: "Sincronizar desde v1" });
    await within(seccion).findByText("ep20-nuevo");
    await usuario.click(within(seccion).getByRole("button", { name: "Sincronizar" }));
    const dialogo = await screen.findByRole("alertdialog");
    await usuario.click(within(dialogo).getByRole("button", { name: "Sincronizar ahora" }));
    expect(
      await within(dialogo).findByText(/Los datos cambiaron mientras revisabas/),
    ).toBeInTheDocument();
    await usuario.click(within(dialogo).getByRole("button", { name: "Sincronizar ahora" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(
      servidor.de("POST", "/api/importacion").map((l) => (l.cuerpo as { digest: string }).digest),
    ).toEqual(["d1", "d2"]);
  });

  it("si todo está al día no ofrece sincronizar", async () => {
    const servidor = preparar();
    servidor.responder("GET /api/importacion", () => ({
      cuerpo: {
        ...PLAN,
        nuevos: [],
        actualizados: [],
        conflictos: [],
        avisos: [],
        eventosNuevos: 0,
      },
    }));
    await abrir();
    const seccion = await screen.findByRole("region", { name: "Sincronizar desde v1" });
    expect(await within(seccion).findByText(/Todo está al día/)).toBeInTheDocument();
    expect(within(seccion).getByRole("button", { name: "Sincronizar" })).toBeDisabled();
  });

  it("si cola.json no se puede leer, muestra el error y deja reintentar", async () => {
    const servidor = preparar();
    servidor.responder("GET /api/importacion", () => ({
      estado: 404,
      cuerpo: { error: { codigo: "no_encontrado", mensaje: "No se encontró la cola de v1." } },
    }));
    await abrir();
    expect(await screen.findByText("No se encontró la cola de v1.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Volver a revisar" })).toBeEnabled();
  });
});

describe("Conexiones: descubrimiento", () => {
  const descubrimiento = {
    videosNuevos: [{ ruta: "out/003-leon/leon-v2.mp4", slug: "003-leon", version: 2 }],
    versionesNuevas: [
      {
        ruta: "projects/prueba/out/prueba-v3.mp4",
        slug: "prueba",
        version: 3,
        episodioId: "ep01-prueba",
        versionActual: 1,
      },
    ],
    portadas: [{ ruta: "out/003-leon/portada-leon-1080x1920.png" }],
  };

  it("«Crear episodio» pide video, portada y fecha y crea un borrador", async () => {
    const servidor = preparar();
    servidor.responder("GET /api/descubrimiento", () => ({ cuerpo: descubrimiento }));
    const creado = vistaDe(crearEpisodio({ numero: 3, id: "ep03-leon" }));
    servidor.responder("POST /api/episodios", () => ({ estado: 201, cuerpo: creado }));
    servidor.poner(creado);
    const { usuario, router } = await abrir();
    const seccion = await screen.findByRole("region", { name: "Descubrimiento de videos" });
    await usuario.click(
      await within(seccion).findByRole("button", { name: "Crear episodio con leon-v2.mp4" }),
    );
    const dialogo = await screen.findByRole("alertdialog", { name: "Nuevo episodio" });
    // La portada del mismo slug se propone sola.
    expect(within(dialogo).getByLabelText("Portada")).toHaveValue(
      "out/003-leon/portada-leon-1080x1920.png",
    );
    await usuario.click(within(dialogo).getByRole("button", { name: "Crear episodio" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/estudio/ep03-leon"));
    const cuerpo = servidor.de("POST", "/api/episodios")[0]?.cuerpo as Record<string, string>;
    expect(cuerpo.video).toBe("out/003-leon/leon-v2.mp4");
    expect(cuerpo.portada).toBe("out/003-leon/portada-leon-1080x1920.png");
    expect(cuerpo.fechaHora).toMatch(/^\d{4}-\d\d-\d\dT15:00:00-06:00$/);
  });

  it("«Usar vN del video» avisa de la invalidación y edita solo el video", async () => {
    const servidor = preparar();
    servidor.responder("GET /api/descubrimiento", () => ({ cuerpo: descubrimiento }));
    servidor.responder("PUT /api/episodios/ep01-prueba", () => ({
      cuerpo: {
        episodio: vistaDe(crearEpisodio({ numero: 1 })),
        cambios: ["video"],
        invalidada: true,
      },
    }));
    const { usuario } = await abrir();
    const seccion = await screen.findByRole("region", { name: "Descubrimiento de videos" });
    await usuario.click(
      await within(seccion).findByRole("button", { name: "Usar v3 del video de ep01-prueba" }),
    );
    const dialogo = await screen.findByRole("alertdialog", { name: "Usar v3 del video" });
    expect(within(dialogo).getByText(/invalida la aprobación/)).toBeInTheDocument();
    await usuario.click(within(dialogo).getByRole("button", { name: "Usar esta versión" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(servidor.de("PUT", "ep01-prueba")[0]?.cuerpo).toEqual({
      version: 1,
      video: "projects/prueba/out/prueba-v3.mp4",
    });
    expect(await screen.findByText(/La aprobación quedó sin efecto/)).toBeInTheDocument();
  });

  it("no ofrece cambiar de versión si el episodio ya tiene algo en una plataforma", async () => {
    const servidor = instalarServidorFalso([
      vistaDe(
        crearEpisodio({
          numero: 1,
          todas: { estado: "aprobado" },
          redes: { youtube: { estado: "programado", idRemoto: "r1" } },
        }),
      ),
    ]);
    servidor.responder("GET /api/conexiones", () => ({
      cuerpo: { redes: REDES_FALSAS, zernio: ZERNIO_SIN_CLAVE },
    }));
    servidor.responder("GET /api/importacion", () => ({ cuerpo: PLAN }));
    servidor.responder("GET /api/descubrimiento", () => ({ cuerpo: descubrimiento }));
    await abrir();
    const boton = await screen.findByRole("button", { name: "Usar v3 del video de ep01-prueba" });
    expect(boton).toBeDisabled();
    expect(screen.getByText(/No se puede cambiar: ya hay algo/)).toBeInTheDocument();
  });
});
