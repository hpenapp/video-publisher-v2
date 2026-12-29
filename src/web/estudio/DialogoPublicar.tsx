import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { NOMBRES_RED, REDES, type Red } from "../../compartido/redes.ts";
import { api, mensajeDeError, nuevoUuid } from "../api/cliente.ts";
import type { EpisodioVista, PublicacionVista, ResultadoSimulacion } from "../api/tipos.ts";
import { AvisoEnLinea, useAvisos } from "../ui/Avisos.tsx";
import { Casilla } from "../ui/Campo.tsx";
import { Dialogo } from "../ui/Dialogo.tsx";
import { Esqueleto } from "../ui/Esqueleto.tsx";
import { IconoRed } from "../ui/IconoRed.tsx";
import { AvisoSimulador, useModoPublicacion } from "./AvisoSimulador.tsx";
import { ResumenSimulacion } from "./DialogoSimulacion.tsx";
import { listaEn, refrescarEpisodio } from "./refrescar.ts";

interface Props {
  episodio: EpisodioVista;
  abierto: boolean;
  onCerrar: () => void;
}

/** Motivo por el que una red no se puede elegir, o `null` si es elegible. */
export function motivoNoElegible(publicacion: PublicacionVista): string | null {
  if (publicacion.estadoVisible === "subiendo") return "Ya tiene una subida en curso.";
  if (publicacion.estado !== "aprobado" || publicacion.idRemoto !== null) {
    return "Ya está en la plataforma.";
  }
  return null;
}

function Contenido({ episodio, onCerrar }: Omit<Props, "abierto">) {
  const cliente = useQueryClient();
  const { avisar } = useAvisos();
  // Se genera al abrir y se conserva en los reintentos: así un reenvío no duplica la subida.
  const [clave] = useState(nuevoUuid);
  const [seleccion, fijarSeleccion] = useState<Red[]>([]);
  const [simulacion, fijarSimulacion] = useState<ResultadoSimulacion | null>(null);
  const [errorSimulacion, fijarErrorSimulacion] = useState<string | null>(null);
  const [enviando, fijarEnviando] = useState(false);
  const [error, fijarError] = useState<string | null>(null);
  const enCurso = useRef(false);

  const elegibles = REDES.filter((red) => motivoNoElegible(episodio.redes[red]) === null);
  const noElegibles = REDES.filter((red) => motivoNoElegible(episodio.redes[red]) !== null);
  // Sin Zernio, Instagram solo sale «ahora» y solo; con Zernio se programa como las demás.
  const aparte = (red: Red) => red === "instagram" && !episodio.redes.instagram.programaPorApi;
  const soloInstagram = seleccion.length === 1 && aparte(seleccion[0] as Red);

  useEffect(() => {
    fijarSimulacion(null);
    fijarErrorSimulacion(null);
    if (seleccion.length === 0) return;
    let vigente = true;
    api
      .simular(episodio.id, { redes: seleccion, inmediato: soloInstagram })
      .then((resultado) => vigente && fijarSimulacion(resultado))
      .catch((causa) => vigente && fijarErrorSimulacion(mensajeDeError(causa)));
    return () => {
      vigente = false;
    };
  }, [episodio.id, seleccion, soloInstagram]);

  function alternar(red: Red) {
    fijarSeleccion((actual) => {
      // Instagram solo sale solo y de inmediato; las demás se programan juntas.
      if (aparte(red)) return actual.includes(red) ? [] : [red];
      const base = actual.filter((r) => !aparte(r));
      return base.includes(red) ? base.filter((r) => r !== red) : [...base, red];
    });
  }

  async function enviar() {
    if (enCurso.current || seleccion.length === 0) return;
    enCurso.current = true;
    fijarEnviando(true);
    fijarError(null);
    try {
      const resultado = await api.publicar(
        episodio.id,
        { redes: seleccion, inmediato: soloInstagram, huella: episodio.huellaActual },
        clave,
      );
      await refrescarEpisodio(cliente, episodio.id);
      const nombres = resultado.trabajos.map((t) => NOMBRES_RED[t.red]);
      avisar("exito", `En cola: ${listaEn(nombres)}. El avance se ve arriba.`);
      for (const { red, motivo } of resultado.omitidas) {
        avisar("info", `${NOMBRES_RED[red]} se omitió: ${motivo}`);
      }
      onCerrar();
    } catch (causa) {
      fijarError(mensajeDeError(causa));
      enCurso.current = false; // Reintentar es legítimo, con la misma clave.
    } finally {
      fijarEnviando(false);
    }
  }

  const simulador = useModoPublicacion() === "simulador";
  // Lo que la comprobación ya descartó no se anuncia en el botón; la petición no cambia.
  const fuera = new Set([
    ...(simulacion?.omitidas ?? []).map((o) => o.red),
    ...(simulacion?.rechazos ?? []).map((r) => r.red),
  ]);
  const queSalen = seleccion.filter((red) => !fuera.has(red));
  const accion =
    seleccion.length === 0
      ? "Elige una red"
      : soloInstagram
        ? "Publicar ahora en Instagram"
        : `Subir a ${listaEn((queSalen.length > 0 ? queSalen : seleccion).map((r) => NOMBRES_RED[r]))}`;

  const etiqueta = simulador && seleccion.length > 0 ? `${accion} (simulado)` : accion;

  return (
    <Dialogo
      abierto
      onCambiar={(valor) => !valor && onCerrar()}
      titulo="Programar / Subir"
      descripcion="Elige las redes. Ninguna viene marcada: tú decides a cuáles se sube."
      ancho="amplio"
      confirmar={{
        etiqueta,
        onClick: () => void enviar(),
        deshabilitado: seleccion.length === 0 || !simulacion?.publicable,
        cargando: enviando,
      }}
    >
      <AvisoSimulador />
      <fieldset className="flex flex-col">
        <legend className="mb-1 text-xs font-medium text-secundario">Redes</legend>
        {elegibles
          .filter((red) => !aparte(red))
          .map((red) => (
            <Casilla
              key={red}
              id={`publicar-${red}`}
              etiqueta={
                <span className="inline-flex items-center gap-1.5">
                  <IconoRed red={red} />
                  {NOMBRES_RED[red]}
                </span>
              }
              marcada={seleccion.includes(red)}
              onCambiar={() => alternar(red)}
            />
          ))}
        {elegibles.every(aparte) && elegibles.length > 0 ? (
          <p className="text-sm text-secundario">Solo queda Instagram por subir.</p>
        ) : null}
      </fieldset>

      {seleccion.some((red) => episodio.redes[red].programaPorApi) ? (
        <p className="text-xs text-secundario">
          Instagram y TikTok se programan en Zernio: salen solos a la hora fijada, aunque esta PC
          esté apagada. La fecha de cada red se cambia en su pestaña.
        </p>
      ) : null}

      {elegibles.includes("instagram") && aparte("instagram") ? (
        <fieldset className="flex flex-col rounded-sm border border-borde p-2">
          <legend className="px-1 text-xs font-medium text-secundario">Instagram, aparte</legend>
          <Casilla
            id="publicar-instagram"
            etiqueta={
              <span className="inline-flex items-center gap-1.5">
                <IconoRed red="instagram" />
                Publicar ahora, en este momento
              </span>
            }
            descripcion="Instagram no permite programar desde aquí. Sale de inmediato y solo, sin las demás redes."
            marcada={seleccion.includes("instagram")}
            onCambiar={() => alternar("instagram")}
          />
        </fieldset>
      ) : null}

      {noElegibles.length > 0 ? (
        <ul className="flex flex-col gap-1 text-xs text-secundario">
          {noElegibles.map((red) => (
            <li key={red}>
              <strong>{NOMBRES_RED[red]}:</strong> {motivoNoElegible(episodio.redes[red])}
            </li>
          ))}
        </ul>
      ) : null}

      {seleccion.length > 0 && !simulacion && !errorSimulacion ? (
        <Esqueleto className="h-20 w-full" etiqueta="Comprobando" />
      ) : null}
      {errorSimulacion ? <AvisoEnLinea tipo="error">{errorSimulacion}</AvisoEnLinea> : null}
      {simulacion ? <ResumenSimulacion episodio={episodio} resultado={simulacion} /> : null}
      {error ? <AvisoEnLinea tipo="error">{error}</AvisoEnLinea> : null}
    </Dialogo>
  );
}

export function DialogoPublicar({ abierto, ...resto }: Props) {
  return abierto ? <Contenido {...resto} /> : null;
}
