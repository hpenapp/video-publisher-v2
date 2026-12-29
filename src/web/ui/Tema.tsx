import { Check, Monitor, Moon, Sun } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useCallback, useEffect, useState } from "react";

export type Tema = "sistema" | "claro" | "oscuro";
const CLAVE = "vp:tema";

function leerTema(): Tema {
  try {
    const guardado = localStorage.getItem(CLAVE);
    return guardado === "claro" || guardado === "oscuro" ? guardado : "sistema";
  } catch {
    return "sistema";
  }
}

/** Los mismos que `--superficie` en `estilos.css` y que los `theme-color` de `index.html`. */
const COLOR_BARRA = { claro: "#ffffff", oscuro: "#14161a" };

function pintarTema(tema: Tema): void {
  if (tema === "sistema") document.documentElement.removeAttribute("data-tema");
  else document.documentElement.setAttribute("data-tema", tema);
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    const delSistema = meta.getAttribute("media")?.includes("dark") ? "oscuro" : "claro";
    meta.setAttribute("content", COLOR_BARRA[tema === "sistema" ? delSistema : tema]);
  }
}

export function aplicarTema(tema: Tema): void {
  pintarTema(tema);
  try {
    if (tema === "sistema") localStorage.removeItem(CLAVE);
    else localStorage.setItem(CLAVE, tema);
  } catch {
    // Sin almacenamiento local: el tema vale solo en esta visita.
  }
}

export function useTema(): [Tema, (tema: Tema) => void] {
  const [tema, fijar] = useState<Tema>(leerTema);
  useEffect(() => pintarTema(tema), [tema]);
  const cambiar = useCallback((nuevo: Tema) => {
    aplicarTema(nuevo);
    fijar(nuevo);
  }, []);
  return [tema, cambiar];
}

const OPCIONES = [
  { valor: "sistema", etiqueta: "Sistema", icono: Monitor },
  { valor: "claro", etiqueta: "Claro", icono: Sun },
  { valor: "oscuro", etiqueta: "Oscuro", icono: Moon },
] as const;

export function SelectorTema() {
  const [tema, cambiar] = useTema();
  const actual = OPCIONES.find((opcion) => opcion.valor === tema) ?? OPCIONES[0];
  return (
    <>
      {/* En móvil, un solo botón con menú: la cabecera cabe en una línea. */}
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger
          data-menu-tema
          aria-label="Cambiar tema"
          className="inline-flex size-11 items-center justify-center rounded-sm border border-borde bg-superficie md:hidden"
        >
          <actual.icono size={16} aria-hidden={true} />
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            sideOffset={6}
            className="entrar-flotante z-50 min-w-40 rounded-md border border-borde bg-elevada p-1 text-sm text-texto shadow-lg"
          >
            <DropdownMenu.RadioGroup value={tema} onValueChange={(v) => cambiar(v as Tema)}>
              {OPCIONES.map(({ valor, etiqueta, icono: Icono }) => (
                <DropdownMenu.RadioItem
                  key={valor}
                  value={valor}
                  className="flex min-h-11 cursor-pointer items-center gap-2 rounded-sm px-2 outline-none data-[highlighted]:bg-fondo data-[state=checked]:text-acento"
                >
                  <Icono size={16} aria-hidden={true} />
                  {etiqueta}
                  <DropdownMenu.ItemIndicator className="ml-auto">
                    <Check size={16} aria-hidden={true} />
                  </DropdownMenu.ItemIndicator>
                </DropdownMenu.RadioItem>
              ))}
            </DropdownMenu.RadioGroup>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <fieldset className="m-0 hidden rounded-sm border border-borde bg-superficie p-0.5 md:inline-flex">
        <legend className="sr-only">Tema</legend>
        {OPCIONES.map(({ valor, etiqueta, icono: Icono }) => (
          <button
            key={valor}
            type="button"
            aria-pressed={tema === valor}
            aria-label={`Tema ${etiqueta.toLowerCase()}`}
            title={etiqueta}
            onClick={() => cambiar(valor)}
            className={`inline-flex size-11 items-center justify-center rounded-sm md:size-7 ${
              tema === valor ? "bg-fondo text-acento" : "text-secundario hover:text-texto"
            }`}
          >
            <Icono size={16} aria-hidden={true} />
          </button>
        ))}
      </fieldset>
    </>
  );
}
