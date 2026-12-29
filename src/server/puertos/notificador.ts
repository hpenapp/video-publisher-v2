/** Puerto del aviso fuera de la app (toast de Windows). Nunca recibe secretos ni rutas. */
export interface Notificador {
  avisar(aviso: { titulo: string; texto: string }): Promise<void>;
}
