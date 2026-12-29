import type { Blocker } from "react-router";
import { Boton } from "../ui/Boton.tsx";
import { Dialogo } from "../ui/Dialogo.tsx";

interface PropsSalida {
  bloqueo: Blocker;
  guardando: boolean;
  onGuardar: () => Promise<boolean>;
  onDescartar: () => void;
}

/** Aparece al intentar salir con cambios sin guardar: Guardar / Descartar / Seguir editando. */
export function DialogoSalida({ bloqueo, guardando, onGuardar, onDescartar }: PropsSalida) {
  const abierto = bloqueo.state === "blocked";
  return (
    <Dialogo
      abierto={abierto}
      onCambiar={(valor) => {
        if (!valor && bloqueo.state === "blocked") bloqueo.reset();
      }}
      titulo="Tienes cambios sin guardar"
      descripcion="Si sales ahora se pierden, a menos que los guardes."
      cancelar="Seguir editando"
      acciones={
        <Boton
          variante="secundario"
          onClick={() => {
            onDescartar();
            if (bloqueo.state === "blocked") bloqueo.proceed();
          }}
        >
          Descartar y salir
        </Boton>
      }
      confirmar={{
        etiqueta: "Guardar y salir",
        cargando: guardando,
        onClick: () => {
          void onGuardar().then((guardado) => {
            if (bloqueo.state !== "blocked") return;
            if (guardado) bloqueo.proceed();
            else bloqueo.reset();
          });
        },
      }}
    />
  );
}

interface PropsConflicto {
  abierto: boolean;
  onElegir: (opcion: "mio" | "guardado") => void;
  onPosponer: () => void;
}

/** El episodio cambió mientras se editaba (409): se elige qué versión conservar. */
export function DialogoConflicto({ abierto, onElegir, onPosponer }: PropsConflicto) {
  return (
    <Dialogo
      abierto={abierto}
      onCambiar={(valor) => !valor && onPosponer()}
      titulo="El episodio cambió mientras lo editabas"
      descripcion="Alguien (u otra pestaña) guardó una versión distinta. Elige cuál conservar."
      cancelar="Decidir después"
      acciones={
        <Boton variante="secundario" onClick={() => onElegir("guardado")}>
          Usar lo guardado
        </Boton>
      }
      confirmar={{ etiqueta: "Mantener lo mío", onClick: () => onElegir("mio") }}
    >
      <p className="text-sm">
        «Mantener lo mío» guarda tus cambios encima de la versión más reciente. «Usar lo guardado»
        descarta lo que escribiste.
      </p>
    </Dialogo>
  );
}
