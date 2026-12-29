import { describe, expect, it } from "vitest";
import type { PlanReprogramacion } from "../../src/server/casos/reprogramar.ts";
import { codigoDe, crearAppPrueba } from "../apoyo/app.ts";
import { fechaRelativa } from "../apoyo/fabricas.ts";

async function montar() {
  const prueba = await crearAppPrueba();
  const { pedir, idDe, guardado } = prueba;
  const simular = (cuerpo: object) => pedir("POST", "/api/reprogramar/simular", { cuerpo });
  const aplicar = (cuerpo: object) => pedir("POST", "/api/reprogramar", { cuerpo });
  const fechas = async (...numeros: number[]) =>
    Promise.all(numeros.map(async (n) => (await guardado(n)).fechaHora));
  // ep02 está en plataforma; ep09 y ep10 son borradores.
  const ids = [idDe(10), idDe(2), idDe(9)];
  return { ...prueba, simular, aplicar, fechas, ids };
}

describe("reprogramar", () => {
  it("desplaza también las fechas por red, omite bloqueados y avisa lo que invalida", async () => {
    const { simular, aplicar, fechas, ids, idDe, pedir, aprobar, guardado, eventos } =
      await montar();
    await pedir("PUT", `/api/episodios/${idDe(9)}`, {
      cuerpo: { version: 1, redes: { tiktok: { fechaHora: fechaRelativa(11, "09:00") } } },
    });
    await aprobar(9);
    const peticion = { ids, modo: "desplazar", dias: 3 };

    const previo = (await simular(peticion)).json<PlanReprogramacion>();
    expect(previo.omitidos).toEqual([{ id: idDe(2), motivo: expect.stringContaining("YouTube") }]);
    expect(previo.cambios).toEqual([
      { id: idDe(10), antes: fechaRelativa(10), despues: fechaRelativa(13), invalida: false },
      { id: idDe(9), antes: fechaRelativa(9), despues: fechaRelativa(12), invalida: true },
    ]);
    expect(await fechas(9, 10)).toEqual([fechaRelativa(9), fechaRelativa(10)]);

    const respuesta = await aplicar({ ...peticion, plan: previo.plan });
    expect(respuesta.statusCode).toBe(200);
    expect(await fechas(2, 9, 10)).toEqual([2, 12, 13].map((d) => fechaRelativa(d)));
    const nueve = await guardado(9);
    expect(nueve.redes.tiktok.fechaHora).toBe(fechaRelativa(14, "09:00"));
    expect(nueve.aprobacion).toBeNull();
    expect(nueve.redes.youtube.estado).toBe("borrador");
    expect(await eventos("reprogramacion")).toHaveLength(2);
  });

  it("en secuencia asigna en el orden recibido y borra las fechas por red", async () => {
    const { simular, aplicar, fechas, ids, idDe, pedir, guardado } = await montar();
    await pedir("PUT", `/api/episodios/${idDe(9)}`, {
      cuerpo: { version: 1, redes: { tiktok: { fechaHora: fechaRelativa(11) } } },
    });
    const inicio = fechaRelativa(20).slice(0, 10);
    const peticion = { ids, modo: "secuencia", inicio, hora: "08:30", cadaDias: 2 };

    const { plan } = (await simular(peticion)).json<PlanReprogramacion>();
    expect((await aplicar({ ...peticion, plan })).statusCode).toBe(200);

    expect(await fechas(10, 9)).toEqual([fechaRelativa(20, "08:30"), fechaRelativa(22, "08:30")]);
    expect((await guardado(9)).redes.tiktok.fechaHora).toBeNull();
  });

  it("rechaza un plan obsoleto sin cambiar nada", async () => {
    const { simular, aplicar, fechas, idDe, pedir } = await montar();
    const peticion = { ids: [idDe(9), idDe(10)], modo: "desplazar", dias: 1 };
    const { plan } = (await simular(peticion)).json<PlanReprogramacion>();
    await pedir("PUT", `/api/episodios/${idDe(10)}`, {
      cuerpo: { version: 1, madeForKids: false },
    });

    const respuesta = await aplicar({ ...peticion, plan });

    expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([409, "plan_obsoleto"]);
    expect(await fechas(9, 10)).toEqual([fechaRelativa(9), fechaRelativa(10)]);
  });

  it("una sola fecha pasada rechaza todo", async () => {
    const { simular, aplicar, fechas, idDe, eventos } = await montar();
    // ep09 (+9 días) caería ayer; ep10 (+10) seguiría en el futuro.
    const peticion = { ids: [idDe(10), idDe(9)], modo: "desplazar", dias: -10 };

    for (const respuesta of [
      await simular(peticion),
      await aplicar({ ...peticion, plan: "cualquiera" }),
    ]) {
      expect([respuesta.statusCode, codigoDe(respuesta)]).toEqual([400, "datos_invalidos"]);
      expect(respuesta.body).toContain(idDe(9));
    }
    expect(await fechas(9, 10)).toEqual([fechaRelativa(9), fechaRelativa(10)]);
    expect(await eventos("reprogramacion")).toEqual([]);
  });

  it("rechaza repetidos, inexistentes y desplazamientos absurdos", async () => {
    const { simular, idDe } = await montar();
    const casos: [object, number][] = [
      [{ ids: [idDe(9), idDe(9)], modo: "desplazar", dias: 1 }, 400],
      [{ ids: ["ep99-nada"], modo: "desplazar", dias: 1 }, 404],
      [{ ids: [idDe(9)], modo: "desplazar", dias: 1e12 }, 400],
    ];
    for (const [peticion, estado] of casos) {
      expect((await simular(peticion)).statusCode).toBe(estado);
    }
  });
});
