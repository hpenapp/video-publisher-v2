import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { NOMBRES_RED, type Red } from "../../compartido/redes.ts";
import { api, mensajeDeError } from "../api/cliente.ts";
import type { EpisodioVista } from "../api/tipos.ts";
import { AvisoEnLinea, useAvisos } from "../ui/Avisos.tsx";
import { Casilla } from "../ui/Campo.tsx";
import { Dialogo } from "../ui/Dialogo.tsx";
import { refrescarEpisodio } from "./refrescar.ts";

interface Props {
  episodio: EpisodioVista;
  red: Red;
  abierto: boolean;
  onCerrar: () => void;
}

function Contenido({ episodio, red, onCerrar }: Omit<Props, "abierto">) {
  const cliente = useQueryClient();
  const { avisar } = useAvisos();
  const [comprobado, fijarComprobado] = useState(false);
  const [enviando, fijarEnviando] = useState(false);
  const [error, fijarError] = useState<string | null>(null);

  async function restablecer() {
    fijarEnviando(true);
    fijarError(null);
    try {
      await api.restablecer(episodio.id, red);
      await refrescarEpisodio(cliente, episodio.id);
      avisar("exito", `${NOMBRES_RED[red]} volvió a empezar.`);
      onCerrar();
    } catch (causa) {
      fijarError(mensajeDeError(causa));
    } finally {
      fijarEnviando(false);
    }
  }

  return (
    <Dialogo
      abierto
      onCambiar={(valor) => !valor && onCerrar()}
      titulo={`Restablecer ${NOMBRES_RED[red]}`}
      descripcion="La red vuelve a aprobada (o a borrador) y se olvida su enlace y su identificador. Si el video sigue en la plataforma, al volver a subirlo quedaría duplicado."
      confirmar={{
        etiqueta: "Restablecer",
        variante: "peligro",
        onClick: () => void restablecer(),
        deshabilitado: !comprobado,
        cargando: enviando,
      }}
    >
      <Casilla
        id="restablecer-comprobado"
        etiqueta="Comprobé en la plataforma que no quedó nada"
        marcada={comprobado}
        onCambiar={fijarComprobado}
      />
      {error ? <AvisoEnLinea tipo="error">{error}</AvisoEnLinea> : null}
    </Dialogo>
  );
}

export function DialogoRestablecer({ abierto, ...resto }: Props) {
  return abierto ? <Contenido {...resto} /> : null;
}
