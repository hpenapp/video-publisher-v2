import { useDescubrimiento } from "../api/consultas.ts";
import type { EpisodioVista } from "../api/tipos.ts";
import { Campo } from "../ui/Campo.tsx";
import type { Formulario } from "./formulario.ts";

interface Props {
  episodio: EpisodioVista;
  valores: Formulario;
  soloLectura: boolean;
  onCambiar: (cambios: Partial<Pick<Formulario, "video" | "portada">>) => void;
}

const SELECTOR =
  "w-full min-h-11 rounded-sm border border-control bg-superficie px-2 text-base text-texto md:min-h-8 md:text-sm disabled:opacity-60";

/** Primero `out/`; dentro de cada grupo se conserva el orden recibido. */
const primeroOut = (rutas: ReadonlySet<string>) =>
  [...rutas].toSorted((a, b) => Number(!a.startsWith("out/")) - Number(!b.startsWith("out/")));

/** Elegir otra versión del video o la portada entre los archivos que ya existen. */
export function SelectorMedios({ episodio, valores, soloLectura, onCambiar }: Props) {
  const { data } = useDescubrimiento(!soloLectura);
  const salida = episodio.versionOut;
  // Lo de `out/` entra primero: está disponible aunque el descubrimiento aún no haya respondido.
  const videos = new Set<string>(salida?.videoNuevo && salida.video ? [salida.video] : []);
  for (const v of data?.versionesNuevas ?? []) {
    if (v.episodioId === episodio.id) videos.add(v.ruta);
  }
  videos.add(episodio.video).add(valores.video);
  const portadas = new Set<string>(salida?.portadaNueva && salida.portada ? [salida.portada] : []);
  for (const p of data?.portadas ?? []) portadas.add(p.ruta);
  portadas.add(valores.portada).add(episodio.portada ?? "");
  portadas.delete("");

  return (
    <div className="flex flex-col gap-3">
      <Campo
        id="campo-episodio-video"
        etiqueta="Video"
        ayuda={
          valores.video !== episodio.video
            ? "Al cambiar de video se invalida la aprobación y se calcula de nuevo la huella."
            : undefined
        }
      >
        <select
          id="campo-episodio-video"
          className={SELECTOR}
          value={valores.video}
          disabled={soloLectura}
          onChange={(e) => onCambiar({ video: e.target.value })}
        >
          {primeroOut(videos).map((ruta) => (
            <option key={ruta} value={ruta}>
              {ruta}
            </option>
          ))}
        </select>
      </Campo>
      <Campo id="campo-episodio-portada" etiqueta="Portada">
        <select
          id="campo-episodio-portada"
          className={SELECTOR}
          value={valores.portada}
          disabled={soloLectura}
          onChange={(e) => onCambiar({ portada: e.target.value })}
        >
          <option value="">Sin portada</option>
          {primeroOut(portadas).map((ruta) => (
            <option key={ruta} value={ruta}>
              {ruta}
            </option>
          ))}
        </select>
      </Campo>
    </div>
  );
}
