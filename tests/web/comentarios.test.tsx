import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type {
  BandejaComentarios,
  Comentario,
  EstadoComentariosRed,
} from "../../src/compartido/comentarios.ts";
import { textoSeguro } from "../../src/web/comentarios/texto.ts";
import { instalarServidorFalso, montar } from "./apoyo.tsx";

const comentario = (n: number, cambios: Partial<Comentario> = {}): Comentario => ({
  id: `instagram:c-${n}`,
  episodioId: "ep01-prueba",
  red: "instagram",
  postRemoto: "post-1",
  autor: `ana${n}`,
  texto: `Comentario ${n}`,
  publicadoEn: "2030-01-09T18:00:00.000Z",
  vistoEn: "2030-01-09T18:10:00.000Z",
  leido: false,
  respondidoEn: null,
  respuesta: null,
  ...cambios,
});

const bandeja = (
  comentarios: Comentario[],
  estados: EstadoComentariosRed[] = [],
): BandejaComentarios => ({
  comentarios,
  estados,
  noLeidos: comentarios.filter((c) => !c.leido).length,
  sinResponder: comentarios.filter((c) => c.respondidoEn === null).length,
});

async function abrir(datos: BandejaComentarios, ruta = "/comentarios") {
  const servidor = instalarServidorFalso([]);
  servidor.responder("GET /api/comentarios", () => ({ cuerpo: datos }));
  servidor.responder("GET /api/comentarios/contadores", () => ({
    cuerpo: { noLeidos: datos.noLeidos, sinResponder: datos.sinResponder },
  }));
  servidor.responder("POST /api/comentarios/leidos", () => ({ estado: 204 }));
  const pantalla = montar(ruta);
  await screen.findByRole("heading", { level: 1, name: "Comentarios" });
  return { servidor, ...pantalla, usuario: userEvent.setup() };
}

describe("textoSeguro", () => {
  it("quita controles y marcas de dirección, y acota la longitud", () => {
    expect(textoSeguro("a\u0000b‮c​d")).toBe("abcd");
    expect(textoSeguro("x".repeat(5000))).toHaveLength(2001);
  });
});

describe("Comentarios", () => {
  it("agrupa por episodio y red, y muestra el texto de terceros solo como texto", async () => {
    const malicioso = "<img src=x onerror=alert(1)> <script>alert(2)</script> **negrita**";
    await abrir(
      bandeja([comentario(1, { texto: malicioso, autor: "<b>mala</b>" }), comentario(2)]),
    );
    const seccion = await screen.findByRole("region", {
      name: "Comentarios de ep01-prueba en Instagram",
    });
    expect(within(seccion).getByText(malicioso)).toBeInTheDocument();
    expect(within(seccion).getByText("@<b>mala</b>")).toBeInTheDocument();
    // Nada de lo escrito por un tercero llega a ser un elemento.
    expect(seccion.querySelector("img, script, b")).toBeNull();
    expect(within(seccion).getAllByRole("listitem")).toHaveLength(2);
  });

  it("pide los «sin responder» por defecto y todos al cambiar el filtro", async () => {
    const { servidor, usuario } = await abrir(bandeja([comentario(1)]));
    await waitFor(() =>
      expect(servidor.de("GET", "/api/comentarios?sinResponder=1").length).toBeGreaterThan(0),
    );
    await usuario.selectOptions(screen.getByLabelText("Mostrar"), "todos");
    await waitFor(() =>
      expect(
        servidor.llamadas.some((l) => l.ruta === "/api/comentarios" && l.metodo === "GET"),
      ).toBe(true),
    );
  });

  it("una limitación de TikTok se explica con claridad, sin tono de error", async () => {
    await abrir(
      bandeja(
        [],
        [
          {
            red: "tiktok",
            estado: "limitacion",
            mensaje: "TikTok solo entrega comentarios con «TikTok for Business».",
            intentadoEn: "2030-01-10T12:00:00.000Z",
          },
        ],
      ),
    );
    const estado = await screen.findByRole("list", { name: "Estado de los comentarios por red" });
    expect(within(estado).getByText(/TikTok for Business/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("No hay comentarios sin responder")).toBeInTheDocument();
  });

  it("el contador de no leídos aparece en la navegación", async () => {
    await abrir(bandeja([comentario(1), comentario(2), comentario(3, { leido: true })]));
    const insignias = await screen.findAllByRole("status", { name: "2 comentarios sin leer" });
    expect(insignias.length).toBeGreaterThan(0);
  });

  it("marca como leídos uno o todos", async () => {
    const { servidor, usuario } = await abrir(bandeja([comentario(1), comentario(2)]));
    await usuario.click(await screen.findByRole("button", { name: "Marcar todo como leído (2)" }));
    await waitFor(() => expect(servidor.de("POST", "/leidos")).toHaveLength(1));
    expect(servidor.de("POST", "/leidos")[0]?.cuerpo).toEqual({});
    await usuario.click(
      screen.getAllByRole("button", { name: /^Marcar como leído el comentario/ })[0] as HTMLElement,
    );
    await waitFor(() => expect(servidor.de("POST", "/leidos")).toHaveLength(2));
    expect(servidor.de("POST", "/leidos")[1]?.cuerpo).toEqual({ ids: ["instagram:c-1"] });
  });
});

describe("Responder (acción pública)", () => {
  it("muestra destino y texto, no envía nada hasta confirmar y envía una sola vez", async () => {
    const { servidor, usuario } = await abrir(bandeja([comentario(1)]));
    let enviadas = 0;
    servidor.responder("POST /api/comentarios/instagram%3Ac-1/responder", () => {
      enviadas += 1;
      return { cuerpo: { ...comentario(1), respondidoEn: "2030-01-10T12:00:00.000Z" } };
    });

    await usuario.click(await screen.findByRole("button", { name: "Responder a @ana1" }));
    const dialogo = await screen.findByRole("alertdialog");
    expect(within(dialogo).getByText(/Instagram · ep01-prueba · @ana1/)).toBeInTheDocument();
    const revisar = within(dialogo).getByRole("button", { name: "Revisar" });
    expect(revisar).toBeDisabled();

    await usuario.type(within(dialogo).getByLabelText("Tu respuesta"), "¡Gracias por verlo!");
    await usuario.click(revisar);
    // Segundo paso: se ve exactamente lo que se publicará y nada se ha enviado todavía.
    expect(within(dialogo).getByTestId("respuesta-a-publicar")).toHaveTextContent(
      "¡Gracias por verlo!",
    );
    expect(within(dialogo).getByText(/cualquiera podrá verla/)).toBeInTheDocument();
    expect(enviadas).toBe(0);

    await usuario.click(within(dialogo).getByRole("button", { name: "Publicar respuesta" }));
    await waitFor(() => expect(enviadas).toBe(1));
    expect(servidor.de("POST", "/responder")[0]?.cuerpo).toEqual({
      texto: "¡Gracias por verlo!",
      confirmado: true,
    });
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("cancelar no envía nada; un error del servidor se muestra y deja volver a intentar", async () => {
    const { servidor, usuario } = await abrir(bandeja([comentario(1)]));
    servidor.responder("POST /api/comentarios/instagram%3Ac-1/responder", () => ({
      estado: 502,
      cuerpo: { error: { codigo: "servicio_externo", mensaje: "Zernio respondió 503." } },
    }));
    await usuario.click(await screen.findByRole("button", { name: "Responder a @ana1" }));
    let dialogo = await screen.findByRole("alertdialog");
    await usuario.type(within(dialogo).getByLabelText("Tu respuesta"), "Hola");
    await usuario.click(within(dialogo).getByRole("button", { name: "Revisar" }));
    await usuario.click(within(dialogo).getByRole("button", { name: "Publicar respuesta" }));
    expect(await within(dialogo).findByText("Zernio respondió 503.")).toBeInTheDocument();

    await usuario.click(within(dialogo).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(servidor.de("POST", "/responder")).toHaveLength(1);

    await usuario.click(screen.getByRole("button", { name: "Responder a @ana1" }));
    dialogo = await screen.findByRole("alertdialog");
    await usuario.click(within(dialogo).getByRole("button", { name: "Cancelar" }));
    expect(servidor.de("POST", "/responder")).toHaveLength(1);
  });
});
