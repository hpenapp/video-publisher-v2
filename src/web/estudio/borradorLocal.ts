/** Borrador local por episodio (`vp:borrador:<id>`). Todo acceso tolera que el almacenamiento falle. */
import { REDES } from "../../compartido/redes.ts";
import type { Formulario } from "./formulario.ts";

export interface BorradorLocal {
  /** Versión del episodio sobre la que se empezó a escribir. */
  version: number;
  guardadoEn: string;
  valores: Formulario;
}

const clave = (id: string) => `vp:borrador:${id}`;

function esFormulario(valor: unknown): valor is Formulario {
  if (typeof valor !== "object" || valor === null) return false;
  const f = valor as Partial<Formulario>;
  return (
    typeof f.fechaHora === "string" &&
    typeof f.madeForKids === "boolean" &&
    typeof f.aiDisclosure === "boolean" &&
    typeof f.video === "string" &&
    typeof f.portada === "string" &&
    typeof f.redes === "object" &&
    f.redes !== null &&
    REDES.every((red) => {
      const r = f.redes?.[red];
      return (
        r !== undefined &&
        typeof r.titulo === "string" &&
        typeof r.texto === "string" &&
        typeof r.hashtags === "string" &&
        typeof r.fechaHora === "string"
      );
    })
  );
}

export function leerBorradorLocal(id: string): BorradorLocal | null {
  try {
    const crudo = localStorage.getItem(clave(id));
    if (crudo === null) return null;
    const dato = JSON.parse(crudo) as Partial<BorradorLocal>;
    if (typeof dato.version !== "number" || !esFormulario(dato.valores)) return null;
    return {
      version: dato.version,
      guardadoEn: String(dato.guardadoEn ?? ""),
      valores: dato.valores,
    };
  } catch {
    return null;
  }
}

export function guardarBorradorLocal(id: string, version: number, valores: Formulario): void {
  try {
    const dato: BorradorLocal = { version, guardadoEn: new Date().toISOString(), valores };
    localStorage.setItem(clave(id), JSON.stringify(dato));
  } catch {
    // Sin almacenamiento (modo privado, cuota llena): se sigue sin borrador local.
  }
}

export function borrarBorradorLocal(id: string): void {
  try {
    localStorage.removeItem(clave(id));
  } catch {
    // Nada que hacer.
  }
}
