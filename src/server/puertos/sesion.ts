/** Puerto de identidad (plan §7.4). En la nube se sustituirá por OIDC. */
export interface Identidad {
  usuario: string;
}

export interface ProveedorSesion {
  /** `null` si la petición no trae una sesión válida. */
  identificar(req: { cookies: Record<string, string | undefined> }): Promise<Identidad | null>;
}
