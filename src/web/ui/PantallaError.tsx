import { TriangleAlert } from "lucide-react";
import { Link, useRouteError } from "react-router";
import { Boton } from "./Boton.tsx";

/**
 * Pantalla de respaldo cuando una ruta lanza una excepción al pintarse. Nunca muestra el detalle
 * técnico (puede traer datos): solo un mensaje claro y salidas. El detalle queda en la consola.
 */
export function PantallaError() {
  const error = useRouteError();
  console.warn(
    "Fallo al pintar la pantalla:",
    error instanceof Error ? error.message : "desconocido",
  );
  return (
    <section
      role="alert"
      className="mx-auto flex w-full max-w-lg flex-col items-start gap-3 p-6"
      aria-labelledby="titulo-error"
    >
      <TriangleAlert size={28} aria-hidden={true} className="text-problema" />
      <h1 id="titulo-error" className="text-lg font-semibold">
        Algo salió mal en esta pantalla
      </h1>
      <p className="text-sm text-secundario">
        Tus datos no se perdieron. Puedes volver al Panel o recargar la página.
      </p>
      <div className="flex flex-wrap gap-2">
        <Link
          to="/"
          className="inline-flex min-h-11 items-center rounded-sm border border-borde bg-superficie px-3 text-sm font-medium md:min-h-8"
        >
          Volver al Panel
        </Link>
        <Boton variante="primario" onClick={() => window.location.reload()}>
          Recargar
        </Boton>
      </div>
    </section>
  );
}
