/**
 * Condición de la desviación 9 de F5: cuando la sesión caduca (`sin_sesion`), la app lleva a
 * `/entrar` y lo escrito en el Estudio no se pierde ni se bloquea la salida.
 */
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { crearEpisodio } from "../apoyo/fabricas.ts";
import { borrador, instalarServidorFalso, montar } from "./apoyo.tsx";

const ID = "ep01-prueba";
const CLAVE_BORRADOR = `vp:borrador:${ID}`;
const SIN_SESION = {
  estado: 401,
  cuerpo: { error: { codigo: "sin_sesion", mensaje: "Hace falta iniciar sesión." } },
};

async function abrirConCambios() {
  const servidor = instalarServidorFalso([borrador()]);
  const pantalla = montar(`/estudio/${ID}`);
  const area = (await screen.findByLabelText("Texto")) as HTMLTextAreaElement;
  const usuario = userEvent.setup();
  await usuario.type(area, " Texto sin guardar.");
  await screen.findByText("Cambios sin guardar");
  return { ...pantalla, servidor, usuario, area };
}

describe("sesión caducada", () => {
  it("al guardar con la sesión caducada va a /entrar, sin diálogo de cambios y sin perder el borrador", async () => {
    const { servidor, usuario, router } = await abrirConCambios();
    servidor.responder(`PUT /api/episodios/${ID}`, () => SIN_SESION);
    servidor.responder("GET /api/sesion", () => ({ cuerpo: { requerida: true, activa: false } }));

    await usuario.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/entrar"));
    expect(await screen.findByLabelText("Clave de acceso")).toBeInTheDocument();
    // La salida no se bloqueó con «Tienes cambios sin guardar».
    expect(screen.queryByRole("alertdialog")).toBeNull();

    // El borrador local sigue intacto, con lo escrito.
    const guardado = JSON.parse(localStorage.getItem(CLAVE_BORRADOR) ?? "null") as {
      valores: { redes: { youtube: { texto: string } } };
    } | null;
    expect(guardado?.valores.redes.youtube.texto).toBe(
      "Los leones duermen mucho. Texto sin guardar.",
    );
  });

  it("una consulta que responde sin_sesion también lleva a /entrar sin tocar el borrador", async () => {
    const { servidor, router, cliente } = await abrirConCambios();
    servidor.responder("GET /api/episodios", () => SIN_SESION);
    servidor.responder("GET /api/sesion", () => ({ cuerpo: { requerida: true, activa: false } }));

    await cliente.invalidateQueries({ queryKey: ["episodios"] });
    await waitFor(() => expect(router.state.location.pathname).toBe("/entrar"));
    // El borrador se vuelca al desmontar el Estudio: se espera a que /entrar esté pintada.
    expect(await screen.findByLabelText("Clave de acceso")).toBeInTheDocument();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(localStorage.getItem(CLAVE_BORRADOR)).not.toBeNull();
  });

  it("tras volver a entrar, al regresar al episodio se ofrece recuperar lo escrito", async () => {
    const { servidor, usuario, router } = await abrirConCambios();
    servidor.responder(`PUT /api/episodios/${ID}`, () => SIN_SESION);
    servidor.responder("GET /api/sesion", () => ({ cuerpo: { requerida: true, activa: false } }));
    await usuario.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/entrar"));

    // La consulta de sesión de /entrar ya salió con la respuesta vieja: así no llega tarde.
    await waitFor(() => expect(servidor.de("GET", "/api/sesion").length).toBeGreaterThan(0));

    // Entra con la clave y la sesión vuelve a estar activa.
    servidor.responder("POST /api/sesion", () => ({ cuerpo: { requerida: true, activa: true } }));
    servidor.responder("GET /api/sesion", () => ({ cuerpo: { requerida: true, activa: true } }));
    await usuario.type(await screen.findByLabelText("Clave de acceso"), "una-clave-larga-123");
    await usuario.click(screen.getByRole("button", { name: "Entrar" }));
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));

    servidor.responder(`PUT /api/episodios/${ID}`, () => ({ estado: 500, cuerpo: {} }));
    await router.navigate(`/estudio/${ID}`);
    expect(
      await screen.findByText(/Hay un borrador sin guardar de la última vez/),
    ).toBeInTheDocument();
    await usuario.click(screen.getByRole("button", { name: "Recuperar borrador" }));
    expect(
      await screen.findByDisplayValue("Los leones duermen mucho. Texto sin guardar."),
    ).toBeInTheDocument();
  });

  it("una clave incorrecta en /entrar no entra en bucle de redirección", async () => {
    const servidor = instalarServidorFalso([borrador()]);
    servidor.responder("GET /api/sesion", () => ({ cuerpo: { requerida: true, activa: false } }));
    servidor.responder("POST /api/sesion", () => ({
      estado: 401,
      cuerpo: { error: { codigo: "sin_sesion", mensaje: "La contraseña no es correcta." } },
    }));
    const usuario = userEvent.setup();
    const { router } = montar("/entrar");
    await usuario.type(await screen.findByLabelText("Clave de acceso"), "incorrecta");
    await usuario.click(screen.getByRole("button", { name: "Entrar" }));
    expect(await screen.findByText("La contraseña no es correcta.")).toBeInTheDocument();
    expect(router.state.location.pathname).toBe("/entrar");
  });

  it("ya con sesión, /entrar devuelve al Panel", async () => {
    instalarServidorFalso(
      [crearEpisodio({ numero: 1 })].map((e) => borrador({ numero: e.numero })),
    );
    const { router } = montar("/entrar");
    await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  });
});
