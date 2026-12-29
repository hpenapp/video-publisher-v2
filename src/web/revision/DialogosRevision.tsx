import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { DESFASE, esFechaHora, formatearFechaHora } from "../../compartido/fechas.ts";
import { api, mensajeDeError } from "../api/cliente.ts";
import { claves } from "../api/consultas.ts";
import type { EntranteVista } from "../api/tipos.ts";
import { AvisoEnLinea } from "../ui/Avisos.tsx";
import { AreaTexto, Campo, Entrada } from "../ui/Campo.tsx";
import { Dialogo } from "../ui/Dialogo.tsx";

interface Comunes {
  onCerrar: () => void;
  /** El episodio ya salió de la bandeja: la página lleva el foco al encabezado. */
  onResuelto: (mensaje: string) => void;
}

/** Lo que cambia al aceptar o devolver: la bandeja, la lista de episodios y el resumen. */
export function useRefrescarRevision() {
  const cliente = useQueryClient();
  return () =>
    Promise.all([
      cliente.invalidateQueries({ queryKey: claves.entrantes }),
      cliente.invalidateQueries({ queryKey: claves.episodios }),
      cliente.invalidateQueries({ queryKey: claves.resumen }),
      cliente.invalidateQueries({ queryKey: claves.descubrimiento }),
    ]);
}

const unir = (fecha: string, hora: string) => `${fecha}T${hora}:00${DESFASE}`;

export function DialogoAceptar({
  entrante,
  onCerrar,
  onResuelto,
}: Comunes & { entrante: EntranteVista }) {
  const refrescar = useRefrescarRevision();
  const [fecha, fijarFecha] = useState(entrante.fechaPropuesta.slice(0, 10));
  const [hora, fijarHora] = useState(entrante.fechaPropuesta.slice(11, 16));
  const [error, fijarError] = useState<string | null>(null);
  const [enviando, fijarEnviando] = useState(false);
  const enCurso = useRef(false);
  const fechaHora = unir(fecha, hora);
  const valida = esFechaHora(fechaHora);

  async function aceptar() {
    if (enCurso.current || !valida) return;
    enCurso.current = true;
    fijarEnviando(true);
    fijarError(null);
    try {
      const { episodioId } = await api.aceptarEntrante(entrante.id, { fechaHora });
      await refrescar();
      onResuelto(
        `Se aceptó ${episodioId}: ya es un borrador del ${formatearFechaHora(fechaHora)}.`,
      );
      onCerrar();
    } catch (causa) {
      fijarError(mensajeDeError(causa));
    } finally {
      enCurso.current = false;
      fijarEnviando(false);
    }
  }

  return (
    <Dialogo
      abierto
      onCambiar={(valor) => !valor && onCerrar()}
      titulo={`Aceptar ${entrante.id}`}
      descripcion="Se crea como borrador con los textos de la carpeta y entra al calendario en la fecha que elijas."
      confirmar={{
        etiqueta: "Aceptar episodio",
        onClick: () => void aceptar(),
        deshabilitado: !valida,
        cargando: enviando,
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <Campo
          id="aceptar-fecha"
          etiqueta="Día de salida"
          error={valida ? null : "Elige un día y una hora válidos."}
        >
          <Entrada
            id="aceptar-fecha"
            type="date"
            value={fecha}
            aria-invalid={valida ? undefined : true}
            aria-describedby={valida ? undefined : "aceptar-fecha-error"}
            onChange={(e) => fijarFecha(e.target.value)}
          />
        </Campo>
        <Campo id="aceptar-hora" etiqueta="Hora (CDMX)">
          <Entrada
            id="aceptar-hora"
            type="time"
            value={hora}
            onChange={(e) => fijarHora(e.target.value)}
          />
        </Campo>
      </div>
      {error ? <AvisoEnLinea tipo="error">{error}</AvisoEnLinea> : null}
    </Dialogo>
  );
}

export function DialogoDevolver({
  entrante,
  onCerrar,
  onResuelto,
}: Comunes & { entrante: EntranteVista }) {
  const refrescar = useRefrescarRevision();
  const [nota, fijarNota] = useState("");
  const [tocado, fijarTocado] = useState(false);
  const [error, fijarError] = useState<string | null>(null);
  const [enviando, fijarEnviando] = useState(false);
  const enCurso = useRef(false);
  const vacia = nota.trim() === "";

  async function devolver() {
    fijarTocado(true);
    if (enCurso.current || vacia) return;
    enCurso.current = true;
    fijarEnviando(true);
    fijarError(null);
    try {
      await api.devolverEntrante(entrante.id, { nota });
      await refrescar();
      onResuelto(`Se devolvió ${entrante.id} con tu nota.`);
      onCerrar();
    } catch (causa) {
      fijarError(mensajeDeError(causa));
    } finally {
      enCurso.current = false;
      fijarEnviando(false);
    }
  }

  const sinNota = tocado && vacia;
  return (
    <Dialogo
      abierto
      onCambiar={(valor) => !valor && onCerrar()}
      titulo={`Devolver ${entrante.id}`}
      descripcion="No se crea ningún episodio. La nota queda guardada para que se corrija en content-creator."
      confirmar={{
        etiqueta: "Devolver con nota",
        onClick: () => void devolver(),
        cargando: enviando,
      }}
    >
      <Campo
        id="devolver-nota"
        etiqueta="Qué hay que corregir (obligatorio)"
        error={sinNota ? "Escribe qué hay que corregir." : null}
      >
        <AreaTexto
          id="devolver-nota"
          rows={4}
          maxLength={2000}
          value={nota}
          aria-required={true}
          aria-invalid={sinNota ? true : undefined}
          aria-describedby={sinNota ? "devolver-nota-error" : undefined}
          onChange={(e) => fijarNota(e.target.value)}
        />
      </Campo>
      {error ? <AvisoEnLinea tipo="error">{error}</AvisoEnLinea> : null}
    </Dialogo>
  );
}

export function DialogoLote({
  entrantes,
  onCerrar,
  onResuelto,
}: Comunes & { entrantes: readonly EntranteVista[] }) {
  const refrescar = useRefrescarRevision();
  const [error, fijarError] = useState<string | null>(null);
  const [fallos, fijarFallos] = useState<{ id: string; motivo: string }[]>([]);
  const [enviando, fijarEnviando] = useState(false);
  const enCurso = useRef(false);

  async function aceptar() {
    if (enCurso.current) return;
    enCurso.current = true;
    fijarEnviando(true);
    fijarError(null);
    fijarFallos([]);
    try {
      const { aceptados, errores } = await api.aceptarLote(entrantes.map((e) => e.id));
      await refrescar();
      if (errores.length > 0) {
        fijarFallos(errores);
        fijarError(
          `Se aceptaron ${aceptados.length}; no se pudo con ${errores.length}. Acepta esos aparte o corrige lo indicado.`,
        );
        return;
      }
      onResuelto(
        aceptados.length === 1
          ? "Se aceptó 1 episodio."
          : `Se aceptaron ${aceptados.length} episodios.`,
      );
      onCerrar();
    } catch (causa) {
      fijarError(mensajeDeError(causa));
    } finally {
      enCurso.current = false;
      fijarEnviando(false);
    }
  }

  return (
    <Dialogo
      abierto
      onCambiar={(valor) => !valor && onCerrar()}
      titulo={
        entrantes.length === 1 ? "Aceptar 1 episodio" : `Aceptar ${entrantes.length} episodios`
      }
      descripcion="Se crean como borradores, cada uno con su fecha propuesta. Después puedes cambiarla en el Estudio."
      confirmar={{ etiqueta: "Aceptar todos", onClick: () => void aceptar(), cargando: enviando }}
    >
      <ul className="flex flex-col gap-1 text-sm">
        {entrantes.map((e) => (
          <li key={e.id} className="flex flex-wrap justify-between gap-x-3">
            <span className="font-medium">{e.id}</span>
            <span className="text-secundario">{formatearFechaHora(e.fechaPropuesta)}</span>
          </li>
        ))}
      </ul>
      {error ? <AvisoEnLinea tipo="error">{error}</AvisoEnLinea> : null}
      {fallos.length > 0 ? (
        <ul aria-label="Errores por episodio" className="flex flex-col gap-1 text-sm text-problema">
          {fallos.map((f) => (
            <li key={f.id} className="wrap-anywhere">
              <span className="font-medium">{f.id}:</span> {f.motivo}
            </li>
          ))}
        </ul>
      ) : null}
    </Dialogo>
  );
}
