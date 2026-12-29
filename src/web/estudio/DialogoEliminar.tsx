import { type QueryClient, type QueryKey, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router";
import { api, mensajeDeError } from "../api/cliente.ts";
import { claves } from "../api/consultas.ts";
import type { EpisodioVista } from "../api/tipos.ts";
import { AvisoEnLinea, useAvisos } from "../ui/Avisos.tsx";
import { Casilla } from "../ui/Campo.tsx";
import { Dialogo } from "../ui/Dialogo.tsx";

interface Props {
  episodio: EpisodioVista;
  abierto: boolean;
  onCerrar: () => void;
  /** Debe soltar lo escrito sin guardar, para que la salida no quede bloqueada. */
  onEliminado: () => void;
}

/**
 * Quita una consulta cuando ya nadie la mira. Quitarla con la pantalla todavía montada (la
 * navegación se pinta después) la volvería a pedir y daría un 404.
 */
function quitarAlSoltarse(cliente: QueryClient, queryKey: QueryKey) {
  const cache = cliente.getQueryCache();
  const consulta = cache.find({ queryKey, exact: true });
  if (!consulta) return;
  if (consulta.getObserversCount() === 0) {
    cache.remove(consulta);
    return;
  }
  const soltar = cache.subscribe((evento) => {
    if (evento.query !== consulta || consulta.getObserversCount() > 0) return;
    soltar();
    cache.remove(consulta);
  });
}

function Contenido({ episodio, onCerrar, onEliminado }: Omit<Props, "abierto">) {
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const { avisar } = useAvisos();
  const [confirmado, fijarConfirmado] = useState(false);
  const [enviando, fijarEnviando] = useState(false);
  const [error, fijarError] = useState<string | null>(null);
  const enCurso = useRef(false);

  async function eliminar() {
    if (enCurso.current) return;
    enCurso.current = true;
    fijarEnviando(true);
    fijarError(null);
    try {
      await api.eliminarEpisodio(episodio.id);
    } catch (causa) {
      fijarError(mensajeDeError(causa));
      fijarEnviando(false);
      enCurso.current = false;
      return;
    }
    // Se repinta ya: el bloqueo de salida tiene que ver que no queda nada sin guardar.
    flushSync(onEliminado);
    // La lista guardada aún lo tiene y `/estudio` abre el primero: se quita antes de salir.
    cliente.setQueryData<{ episodios: EpisodioVista[] }>(claves.episodios, (lista) =>
      lista ? { episodios: lista.episodios.filter((e) => e.id !== episodio.id) } : lista,
    );
    avisar("exito", "Episodio eliminado. Puedes volver a traerlo con «Sincronizar con out/».");
    onCerrar();
    await navegar("/estudio", { replace: true });
    quitarAlSoltarse(cliente, claves.episodio(episodio.id));
    for (const queryKey of [
      claves.episodios,
      claves.resumen,
      claves.embudo,
      claves.entrantes,
      claves.descubrimiento,
      ["bitacora"],
      claves.metricasTodas,
      claves.externos,
    ]) {
      void cliente.invalidateQueries({ queryKey });
    }
  }

  return (
    <Dialogo
      abierto
      onCambiar={(valor) => !valor && onCerrar()}
      titulo={`Eliminar ${episodio.id}`}
      descripcion="Quita el episodio de esta app (no borra archivos de content-creator) y respalda la base antes. Después puedes volver a traerlo con «Sincronizar con out/»."
      confirmar={{
        etiqueta: "Eliminar episodio",
        variante: "peligro",
        onClick: () => void eliminar(),
        deshabilitado: !confirmado,
        cargando: enviando,
      }}
    >
      <Casilla
        id="eliminar-confirmado"
        etiqueta="Entiendo que se borrará de la cola de v2"
        marcada={confirmado}
        onCambiar={fijarConfirmado}
      />
      {error ? <AvisoEnLinea tipo="error">{error}</AvisoEnLinea> : null}
    </Dialogo>
  );
}

export function DialogoEliminar({ abierto, ...resto }: Props) {
  return abierto ? <Contenido {...resto} /> : null;
}
