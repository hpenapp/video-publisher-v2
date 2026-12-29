import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { NOMBRES_RED } from "../../compartido/redes.ts";
import { api, mensajeDeError } from "../api/cliente.ts";
import { claves } from "../api/consultas.ts";
import type { Comentario } from "../api/tipos.ts";
import { AvisoEnLinea, useAvisos } from "../ui/Avisos.tsx";
import { AreaTexto } from "../ui/Campo.tsx";
import { Dialogo } from "../ui/Dialogo.tsx";
import { textoSeguro } from "./texto.ts";

interface Props {
  comentario: Comentario | null;
  onCerrar: () => void;
}

/** Dos pasos: escribir y revisar. Nada se publica hasta pulsar «Publicar respuesta» en el segundo. */
function Contenido({ comentario, onCerrar }: { comentario: Comentario; onCerrar: () => void }) {
  const cliente = useQueryClient();
  const { avisar } = useAvisos();
  const [texto, fijarTexto] = useState("");
  const [revisando, fijarRevisando] = useState(false);
  const [enviando, fijarEnviando] = useState(false);
  const [error, fijarError] = useState<string | null>(null);
  const destino = `${NOMBRES_RED[comentario.red]} · ${comentario.episodioId} · @${textoSeguro(comentario.autor)}`;
  const limpio = texto.trim();

  async function enviar() {
    fijarEnviando(true);
    fijarError(null);
    try {
      await api.responderComentario(comentario.id, { texto: limpio, confirmado: true });
      await cliente.invalidateQueries({ queryKey: claves.comentariosTodos });
      avisar("exito", "Respuesta publicada.");
      onCerrar();
    } catch (causa) {
      fijarError(mensajeDeError(causa));
      fijarRevisando(false);
    } finally {
      fijarEnviando(false);
    }
  }

  return (
    <Dialogo
      abierto
      onCambiar={(valor) => !valor && onCerrar()}
      titulo={revisando ? "Confirma la respuesta pública" : "Responder comentario"}
      descripcion={
        revisando
          ? "Se publicará ahora, a nombre de tu cuenta, y cualquiera podrá verla. No se puede deshacer desde aquí."
          : "Tu respuesta será pública. Podrás revisarla antes de publicarla."
      }
      confirmar={
        revisando
          ? {
              etiqueta: "Publicar respuesta",
              variante: "primario",
              onClick: () => void enviar(),
              cargando: enviando,
            }
          : {
              etiqueta: "Revisar",
              onClick: () => fijarRevisando(true),
              deshabilitado: limpio === "",
            }
      }
      acciones={
        revisando ? (
          <button
            type="button"
            className="min-h-11 rounded-sm border border-borde px-3 text-sm font-medium hover:bg-elevada md:min-h-8"
            onClick={() => fijarRevisando(false)}
            disabled={enviando}
          >
            Volver a editar
          </button>
        ) : undefined
      }
    >
      <dl className="flex flex-col gap-1 text-sm">
        <dt className="text-xs font-medium text-secundario">Destino</dt>
        <dd>{destino}</dd>
        <dt className="text-xs font-medium text-secundario">Comentario</dt>
        <dd className="rounded-sm border border-borde bg-fondo p-2 break-words whitespace-pre-wrap">
          {textoSeguro(comentario.texto)}
        </dd>
      </dl>
      {revisando ? (
        <div className="flex flex-col gap-1">
          <p className="text-xs font-medium text-secundario">Tu respuesta</p>
          <p
            data-testid="respuesta-a-publicar"
            className="rounded-sm border border-borde bg-fondo p-2 text-sm break-words whitespace-pre-wrap"
          >
            {limpio}
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          <label htmlFor="comentario-respuesta" className="text-xs font-medium text-secundario">
            Tu respuesta
          </label>
          <AreaTexto
            id="comentario-respuesta"
            rows={4}
            maxLength={1000}
            value={texto}
            onChange={(e) => fijarTexto(e.target.value)}
          />
        </div>
      )}
      {error ? <AvisoEnLinea tipo="error">{error}</AvisoEnLinea> : null}
    </Dialogo>
  );
}

export function DialogoResponder({ comentario, onCerrar }: Props) {
  return comentario ? (
    <Contenido key={comentario.id} comentario={comentario} onCerrar={onCerrar} />
  ) : null;
}
