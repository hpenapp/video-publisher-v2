import { useConfig } from "../api/consultas.ts";
import { AvisoEnLinea } from "../ui/Avisos.tsx";

export const useModoPublicacion = () => useConfig().data?.modoPublicacion;

/** Los diálogos tapan la banda superior: el modo simulador se repite dentro. */
export function AvisoSimulador() {
  return useModoPublicacion() === "simulador" ? (
    <AvisoEnLinea tipo="info">Modo simulador: nada se envía a las redes.</AvisoEnLinea>
  ) : null;
}
