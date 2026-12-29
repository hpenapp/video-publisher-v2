import { ClipboardCopy, Inbox, Undo2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { mensajeDeError } from "../api/cliente.ts";
import { useEntrantes } from "../api/consultas.ts";
import type { EntranteVista } from "../api/tipos.ts";
import { copiarTexto } from "../estudio/copiar.ts";
import { SincronizarLista } from "../estudio/SincronizarLista.tsx";
import { AvisoEnLinea, useAvisos } from "../ui/Avisos.tsx";
import { Boton } from "../ui/Boton.tsx";
import { Esqueleto } from "../ui/Esqueleto.tsx";
import { Vacio } from "../ui/Vacio.tsx";
import { textoDeCorrecciones } from "./correcciones.ts";
import { DialogoAceptar, DialogoDevolver, DialogoLote } from "./DialogosRevision.tsx";
import { TarjetaEntrante } from "./TarjetaEntrante.tsx";

type Dialogo = { tipo: "aceptar" | "devolver"; id: string } | { tipo: "lote" } | null;

/** La bandeja «Por revisar»: aceptar (con fecha), devolver (con nota) o aceptar varios a la vez. */
export function PaginaRevision() {
  const { data, error, isPending, refetch } = useEntrantes();
  const { avisar } = useAvisos();
  const [dialogo, fijarDialogo] = useState<Dialogo>(null);
  const [elegidos, fijarElegidos] = useState<ReadonlySet<string>>(new Set());
  const encabezado = useRef<HTMLHeadingElement>(null);
  const resuelto = useRef(false);

  const porRevisar = data?.porRevisar ?? [];
  const devueltos = data?.devueltos ?? [];
  // Solo cuentan los que siguen en la bandeja: lo aceptado en otra pestaña ya no está.
  const seleccion = porRevisar.filter((e) => elegidos.has(e.id));
  const enDialogo =
    dialogo && "id" in dialogo ? [...porRevisar].find((e) => e.id === dialogo.id) : undefined;

  const cerrar = () => {
    fijarDialogo(null);
  };
  const abrir = (siguiente: Exclude<Dialogo, null>) => {
    resuelto.current = false;
    fijarDialogo(siguiente);
  };
  const alResolver = (mensaje: string) => {
    resuelto.current = true;
    fijarElegidos(new Set());
    avisar("exito", mensaje);
  };
  const comunes = { onCerrar: cerrar, onResuelto: alResolver };

  // Al resolver, el botón que abrió el diálogo ya no existe: el foco va al encabezado. Se hace
  // después de que el diálogo se desmonte, porque su limpieza también mueve el foco.
  useEffect(() => {
    if (dialogo !== null || !resuelto.current) return;
    resuelto.current = false;
    const temporizador = setTimeout(() => encabezado.current?.focus(), 0);
    return () => clearTimeout(temporizador);
  }, [dialogo]);

  function elegir(id: string, marcado: boolean) {
    const nuevo = new Set(elegidos);
    if (marcado) nuevo.add(id);
    else nuevo.delete(id);
    fijarElegidos(nuevo);
  }

  async function copiarCorrecciones() {
    const copiado = await copiarTexto(textoDeCorrecciones(devueltos));
    avisar(
      copiado ? "exito" : "error",
      copiado
        ? "Correcciones copiadas. Pégalas donde corrijas los episodios."
        : "No se pudo copiar. Selecciona el texto y cópialo a mano.",
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6 p-3 md:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1
            ref={encabezado}
            tabIndex={-1}
            className="flex items-center gap-2 text-xl font-semibold outline-none"
          >
            <Inbox size={20} aria-hidden={true} />
            Por revisar
            <span className="rounded-full bg-fondo px-2 text-sm tabular-nums text-secundario">
              {porRevisar.length}
            </span>
          </h1>
          <p className="max-w-prose text-sm text-secundario">
            Episodios terminados en content-creator («Confirmado: sí»). Acéptalos para crear su
            borrador y llevarlos al calendario, o devuélvelos con una nota.
          </p>
        </div>
        <SincronizarLista />
      </header>

      {error ? (
        <AvisoEnLinea tipo="error">
          {mensajeDeError(error)}{" "}
          <Boton onClick={() => void refetch()} className="ml-2">
            Reintentar
          </Boton>
        </AvisoEnLinea>
      ) : null}

      <section aria-labelledby="titulo-por-revisar" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="titulo-por-revisar" className="text-base font-semibold">
            Esperan tu revisión
          </h2>
          {porRevisar.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <Boton
                onClick={() =>
                  fijarElegidos(
                    seleccion.length === porRevisar.length
                      ? new Set()
                      : new Set(porRevisar.map((e) => e.id)),
                  )
                }
              >
                {seleccion.length === porRevisar.length ? "Quitar selección" : "Elegir todos"}
              </Boton>
              <Boton
                variante="primario"
                disabled={seleccion.length === 0}
                onClick={() => abrir({ tipo: "lote" })}
              >
                {`Aceptar elegidos (${seleccion.length})`}
              </Boton>
            </div>
          ) : null}
        </div>

        {isPending ? (
          <Esqueleto className="h-48" />
        ) : porRevisar.length === 0 ? (
          <div className="rounded-md border border-dashed border-borde">
            <Vacio
              icono={Inbox}
              titulo="No hay episodios por revisar"
              descripcion="Cuando un episodio quede con «- Confirmado: sí» en su publicacion.md y sincronices, aparecerá aquí."
            />
          </div>
        ) : (
          <ul className="flex flex-col gap-3">
            {porRevisar.map((entrante) => (
              <TarjetaEntrante
                key={entrante.id}
                entrante={entrante}
                seleccionado={elegidos.has(entrante.id)}
                onSeleccionar={(marcado) => elegir(entrante.id, marcado)}
                onAceptar={() => abrir({ tipo: "aceptar", id: entrante.id })}
                onDevolver={() => abrir({ tipo: "devolver", id: entrante.id })}
              />
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="titulo-devueltos" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="titulo-devueltos" className="flex items-center gap-2 text-base font-semibold">
            <Undo2 size={16} aria-hidden={true} />
            Devueltos
            <span className="rounded-full bg-fondo px-2 text-sm tabular-nums text-secundario">
              {devueltos.length}
            </span>
          </h2>
          {devueltos.length > 0 ? (
            <Boton
              icono={<ClipboardCopy size={14} aria-hidden={true} />}
              onClick={() => void copiarCorrecciones()}
            >
              Copiar correcciones para content-creator
            </Boton>
          ) : null}
        </div>
        {devueltos.length === 0 ? (
          <p className="text-sm text-secundario">
            Ningún episodio devuelto. Lo que devuelvas aparece aquí con su nota y vuelve a «Por
            revisar» cuando llegue una versión corregida.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {devueltos.map((e) => (
              <FilaDevuelto key={e.id} entrante={e} />
            ))}
          </ul>
        )}
      </section>

      {dialogo?.tipo === "aceptar" && enDialogo ? (
        <DialogoAceptar key={dialogo.id} entrante={enDialogo} {...comunes} />
      ) : null}
      {dialogo?.tipo === "devolver" && enDialogo ? (
        <DialogoDevolver key={dialogo.id} entrante={enDialogo} {...comunes} />
      ) : null}
      {dialogo?.tipo === "lote" ? <DialogoLote entrantes={seleccion} {...comunes} /> : null}
    </div>
  );
}

function FilaDevuelto({ entrante }: { entrante: EntranteVista }) {
  return (
    <li className="flex flex-col gap-1 rounded-md border border-borde bg-superficie p-3 text-sm">
      <p className="font-semibold wrap-anywhere">
        {entrante.id} <span className="font-normal text-secundario">· out/{entrante.carpeta}/</span>
      </p>
      <p className="whitespace-pre-wrap wrap-anywhere">
        <span className="font-medium">Nota: </span>
        {entrante.nota}
      </p>
    </li>
  );
}
