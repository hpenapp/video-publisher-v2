/** Comprobaciones de `Host`, `Origin` y `Content-Type` (plan §7.3). Sin cabeceras CORS. */
const PUERTO_VITE = 5173;
const SOLO_LECTURA = new Set(["GET", "HEAD", "OPTIONS"]);

export interface OpcionesOrigen {
  puerto: number;
  /** Dirección en la que se escucha. */
  host?: string | undefined;
  hostsPermitidos: readonly string[];
  dev?: boolean | undefined;
}

export interface Rechazo {
  estado: 403 | 415;
  codigo: "origen_prohibido" | "tipo_no_soportado";
  mensaje: string;
}

export interface PeticionOrigen {
  method: string;
  headers: {
    host?: string | undefined;
    origin?: string | undefined;
    "content-type"?: string | undefined;
  };
}

const prohibido = (mensaje: string): Rechazo => ({
  estado: 403,
  codigo: "origen_prohibido",
  mensaje,
});

/** Dirección que se muestra al arrancar; las comodín no se pueden visitar. */
export function urlServidor(host: string, puerto: number): string {
  const visible = host === "0.0.0.0" || host === "::" ? "127.0.0.1" : host;
  return `http://${visible.includes(":") ? `[${visible}]` : visible}:${puerto}`;
}

export function crearControlOrigen(opciones: OpcionesOrigen) {
  const { puerto, host: escucha, hostsPermitidos, dev } = opciones;
  const locales = ["127.0.0.1", "localhost", ...(escucha === "::1" ? ["[::1]"] : [])];
  const puertos = dev ? [puerto, PUERTO_VITE] : [puerto];
  const entradas = [
    ...puertos.flatMap((p) => locales.map((local) => `${local}:${p}`)),
    ...hostsPermitidos,
  ].map((host) => host.toLowerCase());
  // `URL` omite el puerto por defecto igual que el navegador.
  const origenes = new Set(
    entradas.flatMap((host) => [
      new URL(`http://${host}`).origin,
      new URL(`https://${host}`).origin,
    ]),
  );
  const hosts = new Set([...entradas, ...entradas.map((h) => new URL(`http://${h}`).host)]);

  return (peticion: PeticionOrigen): Rechazo | null => {
    const { host, origin } = peticion.headers;
    // Un `Host` ajeno delata DNS rebinding.
    if (!host || !hosts.has(host.toLowerCase())) return prohibido("Ese host no está permitido.");
    if (SOLO_LECTURA.has(peticion.method)) return null;
    if (!origin || !origenes.has(origin.toLowerCase())) {
      return prohibido("El origen de la petición no está permitido.");
    }
    if (peticion.method === "DELETE") return null;
    const tipo = peticion.headers["content-type"]?.split(";")[0]?.trim().toLowerCase();
    return tipo === "application/json"
      ? null
      : { estado: 415, codigo: "tipo_no_soportado", mensaje: "Se espera application/json." };
  };
}
