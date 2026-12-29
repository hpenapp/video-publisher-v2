/** Huella SHA-256 del contenido firmado, idéntica a la de v1 (plan §4.2). */
import { createHash } from "node:crypto";
import { REDES } from "../../compartido/redes.ts";
import { type Episodio, ErrorDominio } from "../../compartido/tipos.ts";

/** JSON con claves ordenadas, sin espacios y sin escapar caracteres no ASCII. */
export function jsonCanonico(valor: unknown): string {
  if (typeof valor === "string") {
    if (!valor.isWellFormed()) {
      throw new ErrorDominio("datos_invalidos", "Hay caracteres Unicode incompletos.");
    }
    return JSON.stringify(valor);
  }
  if (valor === null || typeof valor === "boolean" || typeof valor === "number") {
    return JSON.stringify(valor);
  }
  if (Array.isArray(valor)) return `[${valor.map(jsonCanonico).join(",")}]`;
  if (typeof valor === "object") {
    const registro = valor as Record<string, unknown>;
    const pares = Object.keys(registro)
      .sort()
      .map((clave) => `${JSON.stringify(clave)}:${jsonCanonico(registro[clave])}`);
    return `{${pares.join(",")}}`;
  }
  throw new TypeError(`Valor no representable en JSON: ${typeof valor}`);
}

export function calcularHuella(
  episodio: Episodio,
  hashVideo: string | null,
  hashPortada: string | null,
): string {
  const redes = Object.fromEntries(
    REDES.map((red) => {
      const { titulo, texto, hashtags, fechaHora } = episodio.redes[red];
      return [
        red,
        {
          titulo: red === "youtube" ? titulo : null,
          texto,
          hashtags,
          ...(fechaHora === null ? {} : { fechaHora }),
        },
      ];
    }),
  );
  const firmado = {
    id: episodio.id,
    video: hashVideo,
    portada: hashPortada,
    fechaHora: episodio.fechaHora,
    madeForKids: episodio.madeForKids,
    aiDisclosure: episodio.aiDisclosure,
    redes,
  };
  return createHash("sha256").update(jsonCanonico(firmado), "utf8").digest("hex");
}
