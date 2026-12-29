import { type CodigoError, ErrorDominio } from "../../compartido/tipos.ts";

export type { CodigoError };
export { ErrorDominio };

export const ESTADO_HTTP: Record<CodigoError, number> = {
  datos_invalidos: 400,
  sin_sesion: 401,
  origen_prohibido: 403,
  ruta_prohibida: 403,
  publicacion_desactivada: 403,
  no_encontrado: 404,
  version_obsoleta: 409,
  bloqueado: 409,
  aprobacion_invalida: 409,
  plan_obsoleto: 409,
  idempotencia: 409,
  servicio_externo: 502,
  interno: 500,
};

export class ConflictoVersion extends ErrorDominio {
  constructor(mensaje = "El episodio cambió mientras lo editabas. Vuelve a cargarlo.") {
    super("version_obsoleta", mensaje);
    this.name = "ConflictoVersion";
  }
}

export class RutaProhibida extends ErrorDominio {
  constructor(mensaje = "Esa ruta no está permitida.") {
    super("ruta_prohibida", mensaje);
    this.name = "RutaProhibida";
  }
}
