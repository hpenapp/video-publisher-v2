/**
 * Nunca perder lo escrito: el borrador vive en memoria, se copia al almacenamiento local
 * (300 ms después del último cambio), bloquea la navegación y el cierre de la pestaña mientras
 * haya cambios, y no se pisa con los refrescos de datos. Un 409 se resuelve eligiendo versión.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useBlocker } from "react-router";
import { api, ErrorApi, mensajeDeError } from "../api/cliente.ts";
import { claves } from "../api/consultas.ts";
import type { EpisodioVista } from "../api/tipos.ts";
import { useAvisos } from "../ui/Avisos.tsx";
import {
  type BorradorLocal,
  borrarBorradorLocal,
  guardarBorradorLocal,
  leerBorradorLocal,
} from "./borradorLocal.ts";
import { cuerpoEdicion, deEpisodio, type Formulario, iguales, problemasDe } from "./formulario.ts";

export const ESPERA_BORRADOR_MS = 300;

export function useBorrador(episodio: EpisodioVista | undefined) {
  const cliente = useQueryClient();
  const { avisar } = useAvisos();
  const id = episodio?.id;

  const [editado, fijarEditado] = useState<Formulario | null>(null);
  const [versionBase, fijarVersionBase] = useState<number | null>(null);
  const [guardando, fijarGuardando] = useState(false);
  const [conflicto, fijarConflicto] = useState(false);
  const [error, fijarError] = useState<string | null>(null);
  const [recuperable, fijarRecuperable] = useState<BorradorLocal | null>(null);
  const enCurso = useRef(false);

  const servidor = useMemo(() => (episodio ? deEpisodio(episodio) : null), [episodio]);
  const valores = editado ?? servidor;
  const sucio = editado !== null && servidor !== null && !iguales(editado, servidor);
  const problemas = useMemo(
    () => (episodio && valores ? problemasDe(episodio, valores) : []),
    [episodio, valores],
  );

  // Al abrir el episodio: ¿quedó algo escrito la última vez?
  const revisado = useRef<string | null>(null);
  useEffect(() => {
    if (!id || !servidor || revisado.current === id) return;
    revisado.current = id;
    const guardado = leerBorradorLocal(id);
    if (!guardado) return;
    if (iguales(guardado.valores, servidor)) borrarBorradorLocal(id);
    else fijarRecuperable(guardado);
  }, [id, servidor]);

  // Copia local con retardo. Mientras se decide qué hacer con un borrador anterior, no se pisa.
  useEffect(() => {
    if (!id || !sucio || !editado || recuperable) return;
    const espera = setTimeout(
      () => guardarBorradorLocal(id, versionBase ?? 0, editado),
      ESPERA_BORRADOR_MS,
    );
    return () => clearTimeout(espera);
  }, [id, sucio, editado, versionBase, recuperable]);

  // Al desmontar (por ejemplo, al ir a /entrar con la sesión caducada) lo escrito se copia ya,
  // sin esperar los 300 ms.
  const ultimo = useRef({ id, sucio, editado, versionBase, recuperable });
  ultimo.current = { id, sucio, editado, versionBase, recuperable };
  useEffect(
    () => () => {
      const {
        id: idActual,
        sucio: sucioActual,
        editado: escrito,
        versionBase: base,
        recuperable: pendiente,
      } = ultimo.current;
      if (idActual && sucioActual && escrito && !pendiente) {
        guardarBorradorLocal(idActual, base ?? 0, escrito);
      }
    },
    [],
  );

  // Cerrar o recargar: aviso del navegador solo si hay cambios, y copia inmediata.
  useEffect(() => {
    if (!sucio || !id || !editado) return;
    const alSalir = (evento: BeforeUnloadEvent) => {
      evento.preventDefault();
      evento.returnValue = "";
    };
    const alOcultar = () => {
      if (!recuperable) guardarBorradorLocal(id, versionBase ?? 0, editado);
    };
    window.addEventListener("beforeunload", alSalir);
    window.addEventListener("pagehide", alOcultar);
    return () => {
      window.removeEventListener("beforeunload", alSalir);
      window.removeEventListener("pagehide", alOcultar);
    };
  }, [sucio, id, editado, versionBase, recuperable]);

  // Ir a /entrar (sesión caducada) nunca se bloquea: el borrador ya está a salvo en el almacenamiento local.
  const bloqueo = useBlocker(
    ({ currentLocation, nextLocation }) =>
      sucio &&
      currentLocation.pathname !== nextLocation.pathname &&
      nextLocation.pathname !== "/entrar",
  );

  const cambiar = useCallback(
    (transformar: (actual: Formulario) => Formulario) => {
      if (!servidor || !episodio) return;
      fijarEditado((anterior) => transformar(anterior ?? servidor));
      fijarVersionBase((anterior) => anterior ?? episodio.version);
    },
    [servidor, episodio],
  );

  const limpiar = useCallback(() => {
    fijarEditado(null);
    fijarVersionBase(null);
    fijarError(null);
    if (id) borrarBorradorLocal(id);
  }, [id]);

  /** Envía lo escrito sobre la versión indicada. */
  const enviar = useCallback(
    async (base: EpisodioVista, formulario: Formulario, version: number): Promise<boolean> => {
      if (enCurso.current) return false;
      enCurso.current = true;
      fijarGuardando(true);
      fijarError(null);
      try {
        const resultado = await api.editar(base.id, cuerpoEdicion(base, formulario, version));
        cliente.setQueryData(claves.episodio(base.id), resultado.episodio);
        void cliente.invalidateQueries({ queryKey: claves.episodios });
        limpiar();
        avisar(
          "exito",
          resultado.invalidada
            ? "Guardado. La aprobación quedó sin efecto: hay que aprobar de nuevo."
            : "Guardado.",
        );
        return true;
      } catch (causa) {
        if (causa instanceof ErrorApi && causa.codigo === "version_obsoleta") fijarConflicto(true);
        else fijarError(mensajeDeError(causa));
        return false;
      } finally {
        enCurso.current = false;
        fijarGuardando(false);
      }
    },
    [cliente, avisar, limpiar],
  );

  const guardar = useCallback(async (): Promise<boolean> => {
    if (!episodio || !editado) return false;
    return enviar(episodio, editado, versionBase ?? episodio.version);
  }, [episodio, editado, versionBase, enviar]);

  const descartar = useCallback(() => {
    limpiar();
    fijarConflicto(false);
  }, [limpiar]);

  const resolverConflicto = useCallback(
    async (opcion: "mio" | "guardado") => {
      if (!id) return;
      try {
        const ultimo = await api.episodio(id);
        cliente.setQueryData(claves.episodio(id), ultimo);
        void cliente.invalidateQueries({ queryKey: claves.episodios });
        fijarConflicto(false);
        if (opcion === "guardado") {
          limpiar();
          avisar("info", "Se usó la versión guardada.");
        } else if (editado) {
          await enviar(ultimo, editado, ultimo.version);
        }
      } catch (causa) {
        fijarError(mensajeDeError(causa));
      }
    },
    [id, cliente, editado, enviar, limpiar, avisar],
  );

  const recuperar = useCallback(() => {
    if (!recuperable) return;
    fijarEditado(recuperable.valores);
    fijarVersionBase(recuperable.version);
    fijarRecuperable(null);
    if (episodio && recuperable.version !== episodio.version) {
      avisar(
        "info",
        "El episodio cambió desde entonces: al guardar podrás elegir qué versión conservar.",
      );
    }
  }, [recuperable, episodio, avisar]);

  const descartarRecuperable = useCallback(() => {
    if (id) borrarBorradorLocal(id);
    fijarRecuperable(null);
  }, [id]);

  return {
    valores,
    sucio,
    problemas,
    hayErrores: problemas.some((p) => p.nivel === "error"),
    cambiar,
    guardar,
    guardando,
    descartar,
    error,
    conflicto,
    resolverConflicto,
    posponerConflicto: () => fijarConflicto(false),
    recuperable,
    recuperar,
    descartarRecuperable,
    bloqueo,
  };
}
