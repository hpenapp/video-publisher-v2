import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router";
import { crearClienteDeConsultas, redirigirSiCaducaLaSesion } from "./api/clienteConsultas.ts";
import { crearRouter } from "./rutas.tsx";
import "./estilos.css";

const router = crearRouter();
const cliente = crearClienteDeConsultas();
redirigirSiCaducaLaSesion(router);

const raiz = document.getElementById("raiz");
if (!raiz) throw new Error("Falta el elemento #raiz.");

createRoot(raiz).render(
  <StrictMode>
    <QueryClientProvider client={cliente}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
