import { execFile } from "node:child_process";
import http from "node:http";
import https, { request as peticionSegura } from "node:https";
import net from "node:net";
import tls from "node:tls";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { ErrorRedBloqueada, entornoLimpio, esSensible } from "../apoyo/guardia.ts";

// Destinos reservados: aunque la guardia fallara, no saldría nada hacia un servicio real.
const NOMBRE = "externo.invalid";
const IP = "192.0.2.1";

describe("guardia: red", () => {
  it("bloquea fetch hacia fuera", async () => {
    await expect(fetch(`https://${NOMBRE}/`)).rejects.toThrow(ErrorRedBloqueada);
    await expect(fetch(new URL(`http://${IP}/`))).rejects.toThrow(ErrorRedBloqueada);
    await expect(fetch(new Request(`http://${NOMBRE}/`))).rejects.toThrow(ErrorRedBloqueada);
  });

  it.each<[string, () => unknown]>([
    ["http.request con URL", () => http.request(`http://${NOMBRE}/`)],
    ["http.get con opciones", () => http.get({ host: IP, port: 80 })],
    ["https.request", () => https.request({ hostname: NOMBRE })],
    ["https.request importada por nombre", () => peticionSegura(`https://${NOMBRE}/`)],
    ["net.connect(puerto, host)", () => net.connect(443, IP)],
    ["net.createConnection(opciones)", () => net.createConnection({ host: NOMBRE, port: 1 })],
    ["Socket.connect", () => new net.Socket().connect(80, IP)],
    ["tls.connect", () => tls.connect({ host: IP, port: 443 })],
  ])("bloquea %s", (_nombre, conectar) => {
    expect(conectar).toThrow(ErrorRedBloqueada);
  });

  it("deja pasar el bucle local", async () => {
    const servidor = http.createServer((_peticion, respuesta) => respuesta.end("hola"));
    await new Promise<void>((listo) => servidor.listen(0, "127.0.0.1", listo));
    const { port } = servidor.address() as net.AddressInfo;
    try {
      expect(await (await fetch(`http://127.0.0.1:${port}/`)).text()).toBe("hola");
      // «localhost» puede resolver a ::1; aquí solo importa que la guardia no lo bloquee.
      expect(() => http.get(`http://localhost:${port}/`).on("error", () => {})).not.toThrow();
    } finally {
      servidor.closeAllConnections();
      await new Promise((listo) => servidor.close(listo));
    }
  });
});

describe("guardia: entorno", () => {
  it("no quedan variables sensibles en las pruebas", () => {
    expect(Object.keys(process.env).filter(esSensible)).toEqual([]);
  });

  it("entornoLimpio quita lo sensible y conserva el resto", () => {
    const sucio = {
      YOUTUBE_CLIENT_ID: "x",
      META_PAGE_ID: "x",
      tiktok_access_token: "x",
      VP_PUBLICACION: "real",
      CONTENT_CREATOR_ROOT: "x",
      PATH: "p",
      MI_VP_COSA: "q",
    };
    expect(entornoLimpio(sucio)).toEqual({ PATH: "p", MI_VP_COSA: "q" });
  });

  it("en un proceso hijo con --import borra las variables y bloquea la red", async () => {
    const guardia = fileURLToPath(new URL("../apoyo/guardia.ts", import.meta.url));
    const codigo = `
      const quedan = Object.keys(process.env).filter((n) => /^(VP_|META_|CONTENT_CREATOR)/i.test(n));
      const red = await fetch("http://${NOMBRE}/").then(() => "paso", (e) => e.name);
      process.stdout.write(JSON.stringify({ quedan, red }));
    `;
    const { stdout } = await promisify(execFile)(
      process.execPath,
      ["--import", pathToFileURL(guardia).href, "--input-type=module", "-e", codigo],
      {
        env: {
          ...entornoLimpio(),
          VP_PUBLICACION: "real",
          META_PAGE_ID: "ficticio",
          CONTENT_CREATOR_ROOT: "ficticio",
        },
      },
    );
    expect(JSON.parse(stdout)).toEqual({ quedan: [], red: "ErrorRedBloqueada" });
  });
});
