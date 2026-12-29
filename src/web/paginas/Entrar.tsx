import { useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, LogIn } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { Navigate, useNavigate } from "react-router";
import { api, mensajeDeError } from "../api/cliente.ts";
import { claves, useSesion } from "../api/consultas.ts";
import { AvisoEnLinea } from "../ui/Avisos.tsx";
import { Boton } from "../ui/Boton.tsx";
import { Campo, Entrada } from "../ui/Campo.tsx";
import { tituloDe } from "../ui/titulo.ts";

/** Entrada con la clave de acceso (solo hace falta cuando la app se abre desde la red local). */
export function PaginaEntrar() {
  const cliente = useQueryClient();
  const navegar = useNavigate();
  const sesion = useSesion();
  const [clave, fijarClave] = useState("");
  const [error, fijarError] = useState<string | null>(null);
  const [enviando, fijarEnviando] = useState(false);
  const [visible, fijarVisible] = useState(false);
  const campo = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.title = tituloDe("/entrar");
  }, []);

  if (sesion.data && (!sesion.data.requerida || sesion.data.activa)) {
    return <Navigate to="/" replace />;
  }

  async function enviar(evento: FormEvent) {
    evento.preventDefault();
    fijarEnviando(true);
    fijarError(null);
    try {
      await api.entrar(clave);
      await cliente.invalidateQueries({ queryKey: claves.sesion });
      void navegar("/", { replace: true });
    } catch (causa) {
      fijarError(mensajeDeError(causa));
      campo.current?.focus();
    } finally {
      fijarEnviando(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-sm flex-col gap-3 p-4 pt-12">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <img src="/icono.svg" alt="" width={24} height={24} />
        Centro de publicación
      </p>
      <h1 className="text-base font-semibold">Entrar</h1>
      <form onSubmit={(e) => void enviar(e)} className="flex flex-col gap-3">
        <Campo id="entrar-clave" etiqueta="Clave de acceso">
          <div className="flex gap-2">
            <Entrada
              ref={campo}
              id="entrar-clave"
              type={visible ? "text" : "password"}
              autoComplete="current-password"
              autoCapitalize="none"
              spellCheck={false}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? "entrar-error" : undefined}
              value={clave}
              onChange={(e) => fijarClave(e.target.value)}
            />
            <Boton
              className="min-w-11 shrink-0"
              aria-label="Mostrar clave"
              aria-pressed={visible}
              onClick={() => fijarVisible(!visible)}
              icono={
                visible ? (
                  <EyeOff size={16} aria-hidden={true} />
                ) : (
                  <Eye size={16} aria-hidden={true} />
                )
              }
            />
          </div>
        </Campo>
        {error ? (
          <div id="entrar-error">
            <AvisoEnLinea tipo="error">{error}</AvisoEnLinea>
          </div>
        ) : null}
        <Boton
          type="submit"
          variante="primario"
          cargando={enviando}
          disabled={clave === ""}
          icono={<LogIn size={16} aria-hidden={true} />}
        >
          Entrar
        </Boton>
      </form>
    </main>
  );
}
