import { useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useState } from "react";
import { api, mensajeDeError } from "../api/cliente.ts";
import { claves } from "../api/consultas.ts";
import type { ResultadoSincronizar } from "../api/tipos.ts";
import { AvisoEnLinea } from "../ui/Avisos.tsx";
import { Boton } from "../ui/Boton.tsx";

const resumenDe = ({ nuevos, retirados, porRevisar, sinConfirmar }: ResultadoSincronizar) =>
  `${
    nuevos.length === 0
      ? "No hay episodios nuevos por revisar."
      : `Nuevos en «Por revisar»: ${nuevos.join(", ")}.`
  }${retirados.length > 0 ? ` Ya no están confirmados: ${retirados.join(", ")}.` : ""} En la bandeja: ${porRevisar}.${
    sinConfirmar > 0 ? ` Carpetas sin confirmar: ${sinConfirmar}.` : ""
  }`;

/** Lleva a «Por revisar» los episodios confirmados en `out/`. Nunca cambia los que ya están. */
export function SincronizarLista() {
  const cliente = useQueryClient();
  const [resultado, fijarResultado] = useState<ResultadoSincronizar | null>(null);
  const [error, fijarError] = useState<string | null>(null);
  const [enviando, fijarEnviando] = useState(false);

  async function sincronizar() {
    fijarEnviando(true);
    fijarError(null);
    try {
      fijarResultado(await api.sincronizarLista());
      await Promise.all([
        cliente.invalidateQueries({ queryKey: claves.episodios }),
        cliente.invalidateQueries({ queryKey: claves.entrantes }),
        cliente.invalidateQueries({ queryKey: claves.descubrimiento }),
        cliente.invalidateQueries({ queryKey: claves.resumen }),
      ]);
    } catch (causa) {
      fijarError(mensajeDeError(causa));
    } finally {
      fijarEnviando(false);
    }
  }

  return (
    <div className="flex shrink-0 flex-col gap-2">
      <Boton
        cargando={enviando}
        icono={<RefreshCw size={14} aria-hidden={true} />}
        onClick={() => void sincronizar()}
      >
        Sincronizar con out/
      </Boton>
      {error ? <AvisoEnLinea tipo="error">{error}</AvisoEnLinea> : null}
      {resultado ? (
        <div role="status" className="flex flex-col gap-1 text-xs text-secundario wrap-anywhere">
          <p>{resumenDe(resultado)}</p>
          {resultado.errores.map((e) => (
            <p key={e.donde} className="text-problema">
              {e.donde}: {e.motivo}
            </p>
          ))}
          {resultado.avisos.map((aviso) => (
            <p key={aviso}>{aviso}</p>
          ))}
        </div>
      ) : null}
    </div>
  );
}
