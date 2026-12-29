/** Cliente de consultas y redirección cuando la sesión caduca. Lo comparten `main.tsx` y las pruebas. */
import { QueryClient } from "@tanstack/react-query";
import { alCaducarLaSesion, ErrorApi } from "./cliente.ts";

export function crearClienteDeConsultas(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      // El servidor es local: sin red del dispositivo hay que intentarlo igual (y decir que falló),
      // no dejar las peticiones en pausa.
      mutations: { networkMode: "always" },
      queries: {
        networkMode: "always",
        // Con `always` TanStack lo apaga por omisión: al volver la red se refresca ya.
        refetchOnReconnect: true,
        retry: (intentos, error) =>
          !(error instanceof ErrorApi && error.estado < 500 && error.estado !== 0) && intentos < 2,
        refetchOnWindowFocus: true,
      },
    },
  });
}

interface RouterNavegable {
  state: { location: { pathname: string } };
  navigate(a: string): unknown;
}

/**
 * Sesión caducada (`sin_sesion`): se lleva a `/entrar` desde cualquier petición, sea una
 * consulta o una acción. No toca el borrador local: el Estudio lo conserva y lo ofrece al volver.
 * Un error de clave en la propia pantalla de entrada no redirige (ya está ahí).
 */
export function redirigirSiCaducaLaSesion(router: RouterNavegable): () => void {
  return alCaducarLaSesion(() => {
    if (router.state.location.pathname !== "/entrar") void router.navigate("/entrar");
  });
}
