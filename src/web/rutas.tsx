import { createBrowserRouter, createMemoryRouter, Navigate, type RouteObject } from "react-router";
import { PaginaAnalytics } from "./analytics/PaginaAnalytics.tsx";
import { PaginaComentarios } from "./comentarios/PaginaComentarios.tsx";
import { PaginaEstudio } from "./estudio/PaginaEstudio.tsx";
import { PaginaActividad } from "./paginas/Actividad.tsx";
import { PaginaConexiones } from "./paginas/Conexiones.tsx";
import { PaginaEntrar } from "./paginas/Entrar.tsx";
import { PaginaPanel } from "./panel/PaginaPanel.tsx";
import { PaginaRevision } from "./revision/PaginaRevision.tsx";
import { Marco } from "./ui/Marco.tsx";
import { PantallaError } from "./ui/PantallaError.tsx";

/**
 * Dos niveles de respaldo: un fallo dentro de una página se muestra dentro del marco (la
 * navegación sigue a mano); uno del propio marco cae al nivel superior.
 */
export const rutas: RouteObject[] = [
  {
    ErrorBoundary: PantallaError,
    children: [
      // Sin sesión no hay a dónde navegar: Entrar va fuera del marco.
      { path: "/entrar", element: <PaginaEntrar /> },
      {
        element: <Marco />,
        children: [
          {
            ErrorBoundary: PantallaError,
            children: [
              { path: "/", element: <PaginaPanel /> },
              { path: "/revision", element: <PaginaRevision /> },
              { path: "/estudio", element: <PaginaEstudio /> },
              { path: "/estudio/:id", element: <PaginaEstudio /> },
              { path: "/analytics", element: <PaginaAnalytics /> },
              { path: "/comentarios", element: <PaginaComentarios /> },
              { path: "/actividad", element: <PaginaActividad /> },
              { path: "/conexiones", element: <PaginaConexiones /> },
              { path: "*", element: <Navigate to="/" replace /> },
            ],
          },
        ],
      },
    ],
  },
];

export const crearRouter = () => createBrowserRouter(rutas);
export const crearRouterEnMemoria = (entradas: string[]) =>
  createMemoryRouter(rutas, { initialEntries: entradas });
