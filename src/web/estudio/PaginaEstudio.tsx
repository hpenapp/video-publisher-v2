import { ChevronLeft, ChevronRight, Clapperboard, ListVideo } from "lucide-react";
import { Tabs } from "radix-ui";
import { useCallback, useEffect, useState } from "react";
import { Link, Navigate, useParams, useSearchParams } from "react-router";
import { textoCompleto } from "../../compartido/contadores.ts";
import { formatearFechaHora } from "../../compartido/fechas.ts";
import { NOMBRES_RED, REDES, type Red } from "../../compartido/redes.ts";
import { ErrorApi, mensajeDeError } from "../api/cliente.ts";
import { useEpisodio, useEpisodios } from "../api/consultas.ts";
import type { EpisodioVista } from "../api/tipos.ts";
import { AvisoEnLinea, useAvisos } from "../ui/Avisos.tsx";
import { Boton } from "../ui/Boton.tsx";
import { Dialogo } from "../ui/Dialogo.tsx";
import { Esqueleto } from "../ui/Esqueleto.tsx";
import { IconoRed } from "../ui/IconoRed.tsx";
import { Vacio } from "../ui/Vacio.tsx";
import { AvisoVersionOut } from "./AvisoVersionOut.tsx";
import { type AccionMenu, BarraAcciones } from "./BarraAcciones.tsx";
import { copiarTexto } from "./copiar.ts";
import { DialogoAprobar } from "./DialogoAprobar.tsx";
import { DialogoEliminar } from "./DialogoEliminar.tsx";
import { DialogoMarcar } from "./DialogoMarcar.tsx";
import { DialogoPublicar, motivoNoElegible } from "./DialogoPublicar.tsx";
import { DialogoRestablecer } from "./DialogoRestablecer.tsx";
import { DialogoSimulacion } from "./DialogoSimulacion.tsx";
import { DialogoConflicto, DialogoSalida } from "./DialogosBorrador.tsx";
import { CamposEpisodio, EditorRed } from "./EditorRed.tsx";
import { type Formulario, hashtagsDe, idCampo } from "./formulario.ts";
import { ListaEpisodios } from "./ListaEpisodios.tsx";
import { listaEn } from "./refrescar.ts";
import { SelectorMedios } from "./SelectorMedios.tsx";
import { SincronizarLista } from "./SincronizarLista.tsx";
import { siguientePaso } from "./siguientePaso.ts";
import { useBorrador } from "./useBorrador.ts";
import { VistaPrevia } from "./VistaPrevia.tsx";

type Ventana =
  | "aprobar"
  | "publicar"
  | "simular"
  | "marcar"
  | "restablecer"
  | "descartar"
  | "descartarBorrador"
  | "eliminar"
  | null;

const esRed = (valor: string | null): valor is Red => REDES.some((red) => red === valor);

function Editor({
  episodio,
  red,
  onRed,
  anterior,
  siguiente,
}: {
  episodio: EpisodioVista;
  red: Red;
  onRed: (red: Red) => void;
  anterior: EpisodioVista | null;
  siguiente: EpisodioVista | null;
}) {
  const { avisar } = useAvisos();
  const borrador = useBorrador(episodio);
  const { valores, sucio, problemas, guardar, cambiar, hayErrores } = borrador;
  const [dialogo, fijarDialogo] = useState<Ventana>(null);
  const soloLectura = episodio.soloLectura;
  const subiendo = REDES.some((r) => episodio.redes[r].estadoVisible === "subiendo");
  const pendientes = REDES.filter((r) => motivoNoElegible(episodio.redes[r]) === null);

  const paso = siguientePaso({
    sucio: sucio && !soloLectura,
    hayErrores,
    soloLectura,
    subiendo,
    servidor: episodio.siguientePaso,
  });

  const copiar = useCallback(
    async (texto: string, que: string) => {
      const copiado = await copiarTexto(texto);
      avisar(
        copiado ? "exito" : "error",
        copiado ? `${que} copiado.` : "No se pudo copiar. Selecciona el texto y cópialo a mano.",
      );
    },
    [avisar],
  );

  const textoDeRed = useCallback(
    (r: Red) =>
      valores
        ? textoCompleto(r, valores.redes[r].texto, hashtagsDe(valores.redes[r].hashtags))
        : episodio.redes[r].textoCompleto,
    [valores, episodio],
  );

  // Ctrl/⌘ + S guarda y nunca abre el diálogo de guardar página del navegador.
  useEffect(() => {
    const alPulsar = (evento: KeyboardEvent) => {
      if (evento.key.toLowerCase() === "s" && (evento.ctrlKey || evento.metaKey)) {
        evento.preventDefault();
        if (sucio && !soloLectura) void guardar();
      }
    };
    window.addEventListener("keydown", alPulsar);
    return () => window.removeEventListener("keydown", alPulsar);
  }, [sucio, soloLectura, guardar]);

  function irAlPrimerError() {
    const primero = problemas.find((p) => p.nivel === "error");
    if (!primero) return;
    if (primero.red) onRed(primero.red);
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        document.getElementById(idCampo(primero.red ?? "episodio", primero.campo))?.focus(),
      ),
    );
  }

  function principal() {
    if (paso.tipo === "guardar") void guardar();
    else if (paso.tipo === "corregir") irAlPrimerError();
    else if (paso.tipo === "aprobar") fijarDialogo("aprobar");
    else if (paso.tipo === "programar") fijarDialogo("publicar");
    else if (paso.tipo === "copiar") void copiar(textoDeRed(red), `Texto de ${NOMBRES_RED[red]}`);
  }

  const acciones: AccionMenu[] = [];
  const motivoSinSimular = sucio
    ? "Guarda primero"
    : pendientes.length > 0
      ? null
      : episodio.aprobacionVigente
        ? "No quedan redes por subir"
        : "Aprueba primero";
  acciones.push({
    id: "simular",
    etiqueta: "Simular (sin enviar)",
    icono: "simular",
    motivo: motivoSinSimular,
    onElegir: () => fijarDialogo("simular"),
  });
  if (motivoSinSimular === null) {
    if (episodio.aprobacionVigente && paso.tipo !== "programar") {
      acciones.push({
        id: "subir",
        etiqueta: "Programar / Subir…",
        icono: "subir",
        onElegir: () => fijarDialogo("publicar"),
      });
    }
  }
  if (paso.tipo !== "copiar") {
    acciones.push({
      id: "copiar",
      etiqueta: `Copiar texto de ${NOMBRES_RED[red]}`,
      icono: "copiar",
      onElegir: () => void copiar(textoDeRed(red), `Texto de ${NOMBRES_RED[red]}`),
    });
  }
  if (red === "youtube" && valores) {
    acciones.push({
      id: "copiar-titulo",
      etiqueta: "Copiar título de YouTube",
      icono: "copiar",
      onElegir: () => void copiar(valores.redes.youtube.titulo, "Título"),
    });
  }
  const vistaRed = episodio.redes[red];
  if (!sucio && episodio.aprobacion !== null && vistaRed.estado !== "publicado" && !subiendo) {
    acciones.push({
      id: "marcar",
      etiqueta: `Marcar ${NOMBRES_RED[red]} a mano…`,
      icono: "marcar",
      onElegir: () => fijarDialogo("marcar"),
    });
  }
  if (episodio.bloqueadoPor.includes(red) && !subiendo) {
    acciones.push({
      id: "restablecer",
      etiqueta: `Restablecer ${NOMBRES_RED[red]}…`,
      icono: "restablecer",
      peligro: true,
      onElegir: () => fijarDialogo("restablecer"),
    });
  }
  if (sucio) {
    acciones.push({
      id: "descartar",
      etiqueta: "Descartar mis cambios",
      icono: "descartar",
      peligro: true,
      onElegir: () => fijarDialogo("descartar"),
    });
  }

  acciones.push({
    id: "eliminar",
    etiqueta: "Eliminar episodio…",
    icono: "eliminar",
    peligro: true,
    motivo: subiendo ? "Subida en curso" : soloLectura ? "Ya en plataforma" : null,
    onElegir: () => fijarDialogo("eliminar"),
  });

  const textoEstado = sucio
    ? "Cambios sin guardar"
    : subiendo
      ? "Subiendo…"
      : soloLectura
        ? "Solo lectura"
        : episodio.aprobacionVigente
          ? "Aprobado, sin cambios"
          : "Borrador sin aprobar";

  if (!valores) return null;
  const encabezado = `${episodio.id}`;
  const colocar = (cambios: Partial<Formulario>) => cambiar((f) => ({ ...f, ...cambios }));

  return (
    <div className="flex min-w-0 flex-1 flex-col">
      {/* Alto fijo: las flechas llegan con la lista y no deben empujar el episodio. */}
      <div className="flex min-h-[3.8125rem] flex-wrap items-center gap-2 border-b border-borde px-4 py-2 md:min-h-[3.0625rem]">
        <div className="flex items-center gap-1">
          {anterior ? (
            <Link
              to={`/estudio/${encodeURIComponent(anterior.id)}?red=${red}`}
              aria-label={`Episodio anterior: ${anterior.id}`}
              className="inline-flex size-11 items-center justify-center rounded-sm border border-borde bg-superficie md:size-8"
            >
              <ChevronLeft size={16} aria-hidden={true} />
            </Link>
          ) : null}
          {siguiente ? (
            <Link
              to={`/estudio/${encodeURIComponent(siguiente.id)}?red=${red}`}
              aria-label={`Episodio siguiente: ${siguiente.id}`}
              className="inline-flex size-11 items-center justify-center rounded-sm border border-borde bg-superficie md:size-8"
            >
              <ChevronRight size={16} aria-hidden={true} />
            </Link>
          ) : null}
        </div>
        {/* Entero, en varias líneas si hace falta: en táctil no hay `title` que lo revele. */}
        <h1 className="min-w-0 flex-1 text-base font-semibold wrap-anywhere">{encabezado}</h1>
      </div>

      <div className="grid flex-1 content-start gap-4 p-4 md:grid-cols-[minmax(0,240px)_minmax(0,1fr)] xl:grid-cols-[minmax(0,300px)_minmax(0,1fr)]">
        <div className="flex min-w-0 flex-col gap-3 md:sticky md:top-4 md:self-start">
          <VistaPrevia episodio={episodio} />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          {soloLectura ? (
            <AvisoEnLinea tipo="info">
              <p className="font-medium">Solo lectura</p>
              <p>
                {subiendo
                  ? "Hay una subida en curso: espera a que termine antes de cambiar nada. Puedes seleccionar y copiar los textos."
                  : `${
                      episodio.bloqueadoPor.length > 0
                        ? `${listaEn(episodio.bloqueadoPor.map((r) => NOMBRES_RED[r]))} ${
                            // Una subida sin confirmar bloquea igual, pero no se afirma que esté.
                            episodio.bloqueadoPor.some(
                              (r) => episodio.redes[r].estadoVisible === "revisar",
                            )
                              ? episodio.bloqueadoPor.length > 1
                                ? "pueden estar ya"
                                : "puede estar ya"
                              : episodio.bloqueadoPor.length > 1
                                ? "ya están"
                                : "ya está"
                          } en la plataforma y la aprobación cubre todo el episodio. `
                        : ""
                    }Puedes seleccionar y copiar los textos. Para editar, restablece esa red desde «Otras» cuando compruebes en la plataforma que no quedó nada.`}
              </p>
            </AvisoEnLinea>
          ) : null}
          {sucio && soloLectura ? (
            <AvisoEnLinea tipo="error">
              <p>El episodio ya no se puede editar y tus cambios no se pueden guardar.</p>
              <Boton className="mt-2" onClick={() => fijarDialogo("descartar")}>
                Descartar mis cambios
              </Boton>
            </AvisoEnLinea>
          ) : null}
          {borrador.recuperable ? (
            <AvisoEnLinea tipo="info">
              <p className="font-medium">
                Hay un borrador sin guardar de la última vez
                {Number.isNaN(Date.parse(borrador.recuperable.guardadoEn))
                  ? "."
                  : ` (${formatearFechaHora(borrador.recuperable.guardadoEn)}).`}
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Boton variante="primario" onClick={borrador.recuperar}>
                  Recuperar borrador
                </Boton>
                <Boton onClick={() => fijarDialogo("descartarBorrador")}>Descartar borrador</Boton>
              </div>
            </AvisoEnLinea>
          ) : null}
          {borrador.error ? <AvisoEnLinea tipo="error">{borrador.error}</AvisoEnLinea> : null}
          <AvisoVersionOut episodio={episodio} sucio={sucio} />

          <CamposEpisodio
            valores={valores}
            problemas={problemas}
            soloLectura={soloLectura}
            onCambiar={colocar}
          />

          <Tabs.Root value={red} onValueChange={(v) => esRed(v) && onRed(v)}>
            <Tabs.List
              aria-label="Red"
              className="mb-3 grid grid-cols-4 gap-1 rounded-md border border-borde bg-superficie p-1"
            >
              {REDES.map((r) => {
                const conErrores = problemas.some((p) => p.nivel === "error" && p.red === r);
                return (
                  <Tabs.Trigger
                    key={r}
                    value={r}
                    className="flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-sm px-1 text-xs font-medium text-secundario data-[state=active]:bg-fondo data-[state=active]:text-acento md:min-h-9 md:flex-row md:gap-1.5 md:text-sm"
                  >
                    <IconoRed red={r} />
                    <span>{NOMBRES_RED[r]}</span>
                    {conErrores ? <span className="sr-only">(con errores)</span> : null}
                    {conErrores ? (
                      <span aria-hidden={true} className="size-1.5 rounded-full bg-problema" />
                    ) : null}
                  </Tabs.Trigger>
                );
              })}
            </Tabs.List>
            {REDES.map((r) => (
              <Tabs.Content key={r} value={r} className="outline-none">
                {r === red ? (
                  <EditorRed
                    episodio={episodio}
                    red={r}
                    valores={valores.redes[r]}
                    problemas={problemas}
                    soloLectura={soloLectura}
                    onCambiar={(cambios) =>
                      cambiar((f) => ({
                        ...f,
                        redes: { ...f.redes, [r]: { ...f.redes[r], ...cambios } },
                      }))
                    }
                    onCopiar={() => void copiar(textoDeRed(r), `Texto de ${NOMBRES_RED[r]}`)}
                  />
                ) : null}
              </Tabs.Content>
            ))}
          </Tabs.Root>

          <details className="group rounded-sm border border-borde bg-superficie px-3 py-2">
            <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-sm font-medium md:min-h-8 [&::-webkit-details-marker]:hidden">
              <ChevronRight
                size={14}
                aria-hidden={true}
                className="transition-transform duration-100 group-open:rotate-90"
              />
              Cambiar video o portada
            </summary>
            <div className="mt-2">
              <SelectorMedios
                episodio={episodio}
                valores={valores}
                soloLectura={soloLectura}
                onCambiar={colocar}
              />
            </div>
          </details>
        </div>
      </div>

      <BarraAcciones
        paso={paso}
        estado={textoEstado}
        guardando={borrador.guardando}
        onPrincipal={principal}
        acciones={acciones}
      />

      <Dialogo
        abierto={dialogo === "descartar"}
        onCambiar={(valor) => !valor && fijarDialogo(null)}
        titulo="Descartar mis cambios"
        descripcion="Se pierde lo que escribiste desde la última vez que guardaste. No se puede deshacer."
        cancelar="Seguir editando"
        confirmar={{
          etiqueta: "Descartar cambios",
          variante: "peligro",
          onClick: () => {
            borrador.descartar();
            fijarDialogo(null);
          },
        }}
      />
      <Dialogo
        abierto={dialogo === "descartarBorrador"}
        onCambiar={(valor) => !valor && fijarDialogo(null)}
        titulo="Descartar borrador"
        descripcion="Se pierde lo que quedó sin guardar la última vez. No se puede deshacer."
        confirmar={{
          etiqueta: "Descartar definitivamente",
          variante: "peligro",
          onClick: () => {
            borrador.descartarRecuperable();
            fijarDialogo(null);
          },
        }}
      />
      <DialogoSalida
        bloqueo={borrador.bloqueo}
        guardando={borrador.guardando}
        onGuardar={guardar}
        onDescartar={borrador.descartar}
      />
      <DialogoConflicto
        abierto={borrador.conflicto}
        onElegir={(opcion) => void borrador.resolverConflicto(opcion)}
        onPosponer={borrador.posponerConflicto}
      />
      <DialogoAprobar
        episodio={episodio}
        abierto={dialogo === "aprobar"}
        onCerrar={() => fijarDialogo(null)}
      />
      <DialogoPublicar
        episodio={episodio}
        abierto={dialogo === "publicar"}
        onCerrar={() => fijarDialogo(null)}
      />
      <DialogoSimulacion
        episodio={episodio}
        redes={pendientes}
        abierto={dialogo === "simular"}
        onCerrar={() => fijarDialogo(null)}
      />
      <DialogoMarcar
        episodio={episodio}
        red={red}
        abierto={dialogo === "marcar"}
        onCerrar={() => fijarDialogo(null)}
      />
      <DialogoRestablecer
        episodio={episodio}
        red={red}
        abierto={dialogo === "restablecer"}
        onCerrar={() => fijarDialogo(null)}
      />
      <DialogoEliminar
        episodio={episodio}
        abierto={dialogo === "eliminar"}
        onCerrar={() => fijarDialogo(null)}
        onEliminado={() => borrador.descartar()}
      />
    </div>
  );
}

function EpisodioAbierto({ id, episodios }: { id: string; episodios: readonly EpisodioVista[] }) {
  const consulta = useEpisodio(id);
  const [params, fijarParams] = useSearchParams();
  const pedida = params.get("red");
  const red: Red = esRed(pedida) ? pedida : "youtube";
  const fijarRed = useCallback(
    (nueva: Red) => fijarParams({ red: nueva }, { replace: true }),
    [fijarParams],
  );

  if (consulta.isPending) {
    return (
      <div className="flex flex-1 flex-col gap-3 p-4" aria-busy={true}>
        <Esqueleto className="h-8 w-64" etiqueta="Cargando episodio" />
        <Esqueleto className="h-96 w-full" />
      </div>
    );
  }
  if (consulta.isError && !consulta.data) {
    const noExiste = consulta.error instanceof ErrorApi && consulta.error.estado === 404;
    return (
      <>
        <h1 className="sr-only">Estudio</h1>
        <Vacio
          icono={Clapperboard}
          titulo={noExiste ? "Ese episodio no existe" : "No se pudo cargar el episodio"}
          descripcion={noExiste ? "Elige otro de la lista." : mensajeDeError(consulta.error)}
          accion={
            noExiste ? undefined : <Boton onClick={() => void consulta.refetch()}>Reintentar</Boton>
          }
        />
      </>
    );
  }
  const indice = episodios.findIndex((e) => e.id === id);
  return (
    <Editor
      episodio={consulta.data}
      red={red}
      onRed={fijarRed}
      anterior={indice > 0 ? (episodios[indice - 1] ?? null) : null}
      siguiente={indice >= 0 ? (episodios[indice + 1] ?? null) : null}
    />
  );
}

export function PaginaEstudio() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const lista = useEpisodios();
  const [panelAbierto, fijarPanel] = useState(false);
  const episodios = lista.data?.episodios ?? [];
  const red = esRed(params.get("red")) ? params.get("red") : null;

  if (!id && episodios[0]) {
    return <Navigate to={`/estudio/${encodeURIComponent(episodios[0].id)}`} replace />;
  }

  const panel = (alElegir?: () => void) => (
    <>
      <SincronizarLista />
      <ListaEpisodios
        episodios={episodios}
        actual={id}
        red={red ?? undefined}
        onElegir={alElegir}
      />
    </>
  );

  return (
    <div className="flex min-w-0 flex-1">
      <aside
        aria-label="Episodios"
        data-lista-episodios
        // El margen inferior deja subir el último episodio aunque la cabecera empuje el panel.
        className="sticky top-0 hidden h-dvh w-[260px] shrink-0 flex-col gap-2 overflow-y-auto border-r border-borde bg-superficie p-3 pb-32 xl:flex"
      >
        <h2 className="text-xs font-semibold uppercase tracking-wide text-secundario">Episodios</h2>
        {lista.isPending ? (
          <Esqueleto className="h-40 w-full" etiqueta="Cargando episodios" />
        ) : (
          panel()
        )}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {(lista.isError && !lista.data) || (lista.data && episodios.length === 0) ? (
          <h1 className="sr-only">Estudio</h1>
        ) : null}
        <div className="border-b border-borde px-4 py-2 xl:hidden">
          <Boton
            icono={<ListVideo size={16} aria-hidden={true} />}
            aria-expanded={panelAbierto}
            aria-controls="panel-episodios"
            onClick={() => fijarPanel(!panelAbierto)}
          >
            Episodios{episodios.length > 0 ? ` (${episodios.length})` : ""}
          </Boton>
          {panelAbierto ? (
            <div
              id="panel-episodios"
              data-lista-episodios
              className="mt-2 max-h-[50vh] overflow-y-auto"
            >
              {panel(() => fijarPanel(false))}
            </div>
          ) : null}
        </div>

        {lista.isError && !lista.data ? (
          <Vacio
            icono={Clapperboard}
            titulo="No se pudo cargar la lista"
            descripcion={mensajeDeError(lista.error)}
            accion={<Boton onClick={() => void lista.refetch()}>Reintentar</Boton>}
          />
        ) : lista.data && episodios.length === 0 ? (
          <Vacio
            icono={Clapperboard}
            titulo="Todavía no hay episodios"
            descripcion="Confirma un episodio en content-creator y sincroniza con out/, o importa la cola de v1."
          />
        ) : id ? (
          <EpisodioAbierto key={id} id={id} episodios={episodios} />
        ) : (
          <div className="p-4">
            <Esqueleto className="h-8 w-64" etiqueta="Cargando" />
          </div>
        )}
      </div>
    </div>
  );
}
