/** Cálculos de la pantalla Analytics (puros, para probarlos sin montar nada). */
import { type CampoMetrica, type Metricas, sumarMetricas } from "../../compartido/metricas.ts";
import type { Red } from "../../compartido/redes.ts";
import type { PanelMetricas, PuntoSerie, RedMetricas } from "../api/tipos.ts";

export const CAMPOS_TARJETA = [
  { campo: "vistas", etiqueta: "Vistas" },
  { campo: "meGusta", etiqueta: "Me gusta" },
  { campo: "comentarios", etiqueta: "Comentarios" },
  { campo: "compartidos", etiqueta: "Compartidos" },
] as const satisfies readonly { campo: CampoMetrica & keyof PuntoSerie; etiqueta: string }[];

/** Las redes del filtro (`null` = todas) que tienen alguna lectura. */
export function redesConDatos(panel: PanelMetricas, red: Red | null): RedMetricas[] {
  return panel.redes.filter((r) => (red === null || r.red === red) && r.estado === "ok");
}

export function totalesDe(redes: readonly RedMetricas[]) {
  return {
    total: sumarMetricas(redes.map((r) => r.total)),
    ganancia: sumarMetricas(redes.map((r) => r.ganancia)),
  };
}

/** Suma las series de varias redes día a día. */
export function serieDe(redes: readonly RedMetricas[]): PuntoSerie[] {
  const dias = redes[0]?.serie ?? [];
  return dias.map((punto, i) => ({
    dia: punto.dia,
    vistas: redes.reduce((s, r) => s + (r.serie[i]?.vistas ?? 0), 0),
    meGusta: redes.reduce((s, r) => s + (r.serie[i]?.meGusta ?? 0), 0),
    comentarios: redes.reduce((s, r) => s + (r.serie[i]?.comentarios ?? 0), 0),
    compartidos: redes.reduce((s, r) => s + (r.serie[i]?.compartidos ?? 0), 0),
  }));
}

/** Puntos `x,y` de una polilínea en un recuadro `ancho × alto`, con el mínimo abajo. */
export function puntosDeLinea(valores: readonly number[], ancho: number, alto: number): string {
  if (valores.length === 0) return "";
  const minimo = Math.min(...valores);
  const rango = Math.max(...valores) - minimo;
  return valores
    .map((valor, i) => {
      const x = valores.length === 1 ? ancho / 2 : (i / (valores.length - 1)) * ancho;
      const y = rango === 0 ? alto / 2 : alto - ((valor - minimo) / rango) * alto;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
}

const formato = new Intl.NumberFormat("es-MX");
export const numero = (valor: number | null): string =>
  valor === null ? "—" : formato.format(valor);

export const hayMetricas = (metricas: Metricas): boolean =>
  Object.values(metricas).some((valor) => valor !== null);
