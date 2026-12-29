import { Search } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router";
import { formatearFechaHora } from "../../compartido/fechas.ts";
import { REDES } from "../../compartido/redes.ts";
import type { EpisodioVista } from "../api/tipos.ts";
import { Boton } from "../ui/Boton.tsx";
import { Entrada } from "../ui/Campo.tsx";
import { IconoRed } from "../ui/IconoRed.tsx";
import { Insignia } from "../ui/Insignia.tsx";
import { Leyenda } from "../ui/Leyenda.tsx";
import { Vacio } from "../ui/Vacio.tsx";

interface Props {
  episodios: readonly EpisodioVista[];
  actual?: string;
  red?: string;
  onElegir?: () => void;
}

/** Desplaza solo el panel de la lista: `scrollIntoView` movería también la página. */
function mostrarEnSuLista(enlace: HTMLElement) {
  const zona = enlace.closest<HTMLElement>("[data-lista-episodios]");
  if (!zona) return;
  const marco = zona.getBoundingClientRect();
  const caja = enlace.getBoundingClientRect();
  const sobra = caja.bottom - Math.min(marco.bottom, window.innerHeight);
  if (sobra > 0) zona.scrollTop += sobra;
  else if (caja.top < marco.top) zona.scrollTop -= marco.top - caja.top;
}

export function ListaEpisodios({ episodios, actual, red, onElegir }: Props) {
  const [busqueda, fijarBusqueda] = useState("");
  const termino = busqueda.trim().toLowerCase();
  const visibles = termino
    ? episodios.filter((e) => e.id.toLowerCase().includes(termino))
    : episodios;
  const enlaceActual = useRef<HTMLAnchorElement>(null);
  const hayLista = episodios.length > 0;

  // El episodio abierto queda a la vista aunque esté al final de una lista larga.
  useEffect(() => {
    if (actual && hayLista && enlaceActual.current) mostrarEnSuLista(enlaceActual.current);
  }, [actual, hayLista]);

  // Sin encogerse: así el margen inferior del panel queda detrás del último episodio.
  return (
    <div className="flex shrink-0 flex-col gap-2">
      <div className="relative">
        <Search
          size={14}
          aria-hidden={true}
          className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-secundario"
        />
        <Entrada
          type="search"
          aria-label="Buscar episodio"
          placeholder="Buscar episodio"
          value={busqueda}
          onChange={(e) => fijarBusqueda(e.target.value)}
          className="pl-8"
        />
      </div>
      <Leyenda estados={visibles.flatMap((e) => REDES.map((r) => e.redes[r].estadoVisible))} />
      {visibles.length === 0 ? (
        <Vacio
          titulo="Sin resultados"
          descripcion="Ningún episodio coincide con la búsqueda."
          accion={<Boton onClick={() => fijarBusqueda("")}>Limpiar búsqueda</Boton>}
        />
      ) : (
        <ul className="flex flex-col gap-1">
          {visibles.map((episodio) => {
            const activo = episodio.id === actual;
            return (
              <li key={episodio.id}>
                <Link
                  ref={activo ? enlaceActual : undefined}
                  to={{
                    pathname: `/estudio/${encodeURIComponent(episodio.id)}`,
                    search: red ? `?red=${red}` : "",
                  }}
                  aria-current={activo ? "page" : undefined}
                  onClick={onElegir}
                  className={`flex min-h-11 flex-col justify-center gap-0.5 rounded-sm border px-2 py-1.5 md:min-h-0 ${
                    activo
                      ? "border-acento bg-elevada"
                      : "border-transparent hover:border-borde hover:bg-elevada"
                  }`}
                >
                  <span className="text-sm font-medium wrap-anywhere">{episodio.id}</span>
                  <span className="text-xs text-secundario">
                    {formatearFechaHora(episodio.fechaHora)}
                  </span>
                  <span className="flex items-center gap-1.5">
                    {REDES.map((r) => (
                      <span key={r} className="inline-flex items-center gap-0.5">
                        <IconoRed red={r} tamano={12} className="text-secundario" />
                        <Insignia estado={episodio.redes[r].estadoVisible} compacta />
                      </span>
                    ))}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
