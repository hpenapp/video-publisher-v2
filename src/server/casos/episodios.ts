/** Casos de uso de episodios (plan §4.4 y §6). Los hashes se calculan fuera de la transacción. */
import type {
  CuerpoAprobar,
  CuerpoCrearEpisodio,
  CuerpoEditarEpisodio,
  CuerpoMarcar,
} from "../../compartido/esquemas.ts";
import * as reglas from "../../compartido/estados.ts";
import { instante } from "../../compartido/fechas.ts";
import { claveIdempotencia, REDES, type Red } from "../../compartido/redes.ts";
import type { Episodio, EstadoTrabajo, Publicacion } from "../../compartido/tipos.ts";
import { ErrorDominio, RutaProhibida } from "../dominio/errores.ts";
import { calcularHuella } from "../dominio/huella.ts";
import { construirVista, type EpisodioVista } from "../dominio/vista.ts";
import type { Almacen, Trabajo, Tx } from "../puertos/almacen.ts";
import { type AlmacenMedios, carpetaNumerada, esRutaDeMedio } from "../puertos/medios.ts";
import type { Publicadores } from "../puertos/publicador.ts";
import type { Reloj } from "../puertos/reloj.ts";
import { ocultar } from "../seguridad/ocultar.ts";
import { sinRutas } from "../seguridad/sin-rutas.ts";
import type { ServicioHashes } from "./hashes.ts";
import { salidasPorNumero, type UltimaSalida } from "./versiones-video.ts";

const TODOS_LOS_TRABAJOS = 10_000;

export interface DependenciasEpisodios {
  almacen: Almacen;
  medios: AlmacenMedios;
  hashes: ServicioHashes;
  reloj: Reloj;
  /** Solo para `ocultar()`. */
  entorno: Record<string, string | undefined>;
  /** Para saber qué redes programa Zernio y borrar el post remoto al restablecer. */
  publicadores?: Publicadores;
}

/** Un solo hash a la vez, también entre peticiones simultáneas: el contenido vive en un HDD. */
export function hashesEnFila(servicio: ServicioHashes): ServicioHashes {
  let fila: Promise<unknown> = Promise.resolve();
  return {
    hashArchivo(ruta, opciones) {
      const resultado = fila.then(() => servicio.hashArchivo(ruta, opciones));
      fila = resultado.catch(() => {});
      return resultado;
    },
  };
}

export function noExisteEpisodio(): ErrorDominio {
  return new ErrorDominio("no_encontrado", "No existe ese episodio.");
}

async function exigirEpisodio(tx: Tx, id: string): Promise<Episodio> {
  const episodio = await tx.episodios.obtener(id);
  if (!episodio) throw noExisteEpisodio();
  return episodio;
}

function exigir(resultado: reglas.Resultado): Episodio {
  if (resultado instanceof ErrorDominio) throw resultado;
  return resultado;
}

/** Fallo al leer un archivo (ya no está, bloqueado, sin permiso…), no de la base. */
function esFalloDeLectura(error: unknown): boolean {
  if (error instanceof ErrorDominio) return error.codigo === "no_encontrado";
  const { errno, syscall } = error as NodeJS.ErrnoException;
  return typeof errno === "number" && typeof syscall === "string";
}

function noEsRepetido(episodios: readonly Episodio[], video: string, propio?: string): void {
  const otro = episodios.find((e) => e.video === video && e.id !== propio);
  if (otro) throw new ErrorDominio("bloqueado", `Ese video ya lo usa ${otro.id}.`);
}

/** La vista nunca lleva secretos ni rutas absolutas, aunque una fila de la base los traiga. */
function sanear(vista: EpisodioVista, entorno: DependenciasEpisodios["entorno"]): EpisodioVista {
  const limpio = (valor: string | null) =>
    valor === null ? null : sinRutas(ocultar(valor, entorno));
  const redes = Object.fromEntries(
    REDES.map((red) => {
      const publicacion = vista.redes[red];
      const trabajo = publicacion.trabajo && {
        ...publicacion.trabajo,
        error: limpio(publicacion.trabajo.error),
      };
      return [
        red,
        {
          ...publicacion,
          ultimoError: limpio(publicacion.ultimoError),
          nota: limpio(publicacion.nota),
          trabajo,
        },
      ];
    }),
  ) as EpisodioVista["redes"];
  return {
    ...vista,
    redes,
    video: esRutaDeMedio(vista.video) ? vista.video : "",
    portada: vista.portada === null || esRutaDeMedio(vista.portada) ? vista.portada : "",
  };
}

/** Campos que difieren, con la forma `redes.<red>.<campo>`. */
function camposCambiados(antes: Episodio, despues: Episodio): string[] {
  const campos = (
    ["fechaHora", "madeForKids", "aiDisclosure", "video", "videoSha256", "portada"] as const
  ).filter((campo) => antes[campo] !== despues[campo]);
  const deRedes = REDES.flatMap((red) =>
    (["titulo", "texto", "hashtags", "fechaHora"] as const)
      .filter(
        (campo) =>
          JSON.stringify(antes.redes[red][campo]) !== JSON.stringify(despues.redes[red][campo]),
      )
      .map((campo) => `redes.${red}.${campo}`),
  );
  return [...campos, ...deRedes];
}

export function slugDeId(slug: string): string {
  const normal = slug
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return normal || "video";
}

/** El número lo manda la carpeta `out/<NNN-slug>/`; si está usado no se renumera. */
function numeroNuevo(slug: string, existentes: readonly Episodio[]) {
  const carpeta = carpetaNumerada(slug);
  if (!carpeta) throw new ErrorDominio("datos_invalidos", "La carpeta no tiene número.");
  const otro = existentes.find((e) => e.numero === carpeta.numero);
  if (otro) {
    throw new ErrorDominio(
      "bloqueado",
      `El número ${carpeta.numero} de la carpeta «${slug}» ya lo usa ${otro.id}. Cambia el número de la carpeta en content-creator.`,
    );
  }
  return carpeta;
}

/** Un video de `out/` solo sirve al episodio con el número de su carpeta. */
function exigirMismoNumero(video: string, episodio: Episodio) {
  const [raiz, slug = ""] = video.split("/");
  const carpeta = raiz === "out" ? carpetaNumerada(slug) : null;
  if (carpeta && carpeta.numero !== episodio.numero) {
    throw new ErrorDominio(
      "bloqueado",
      `La carpeta «${slug}» es del episodio ${carpeta.numero}, pero ${episodio.id} es el ${episodio.numero}.`,
    );
  }
}

export function crearCasosEpisodios(deps: DependenciasEpisodios) {
  const { almacen, medios, hashes, reloj, entorno, publicadores } = deps;
  const programan = REDES.filter((red) => publicadores?.[red].programa === true);
  /** `null` si no existe o la ruta guardada no está permitida. */
  async function hashDe(ruta: string | null, sinCache = false): Promise<string | null> {
    if (ruta === null) return null;
    try {
      return await hashes.hashArchivo(ruta, { sinCache });
    } catch (error) {
      if (error instanceof RutaProhibida) return null;
      throw error;
    }
  }

  /** Para mostrar: un archivo ilegible cuenta como ausente y no tumba el listado. */
  async function hashLegible(ruta: string | null, sinCache = false): Promise<string | null> {
    try {
      return await hashDe(ruta, sinCache);
    } catch (error) {
      if (esFalloDeLectura(error)) return null;
      throw error;
    }
  }

  /** Si `out/` no se puede leer, los episodios se muestran sin `versionOut`. */
  async function leerSalidas(): Promise<Map<number, UltimaSalida>> {
    try {
      return salidasPorNumero(await medios.carpetasSalida(), await medios.listar());
    } catch (error) {
      if (esFalloDeLectura(error)) return new Map();
      throw error;
    }
  }

  async function armar(
    episodio: Episodio,
    trabajos: readonly Trabajo[],
    salidas: ReadonlyMap<number, UltimaSalida>,
  ): Promise<EpisodioVista> {
    const hashVideo = await hashLegible(episodio.video);
    const hashPortada = await hashLegible(episodio.portada);
    return sanear(
      construirVista(episodio, {
        hashVideo,
        hashPortada,
        trabajos: trabajos.filter((t) => t.episodioId === episodio.id),
        ahora: reloj.ahora(),
        programan,
        salida: salidas.get(episodio.numero),
      }),
      entorno,
    );
  }

  async function obtener(id: string): Promise<EpisodioVista> {
    const { episodio, trabajos } = await almacen.leer(async (tx) => ({
      episodio: await exigirEpisodio(tx, id),
      trabajos: await tx.trabajos.listar(TODOS_LOS_TRABAJOS),
    }));
    return armar(episodio, trabajos, await leerSalidas());
  }

  async function listar(): Promise<EpisodioVista[]> {
    const { episodios, trabajos } = await almacen.leer(async (tx) => ({
      episodios: await tx.episodios.listar(),
      trabajos: await tx.trabajos.listar(TODOS_LOS_TRABAJOS),
    }));
    const vistas: EpisodioVista[] = [];
    const salidas = await leerSalidas();
    // En serie a propósito (HDD).
    for (const episodio of episodios) vistas.push(await armar(episodio, trabajos, salidas));
    return vistas.sort(
      (a, b) => instante(a.fechaHora) - instante(b.fechaHora) || a.numero - b.numero,
    );
  }

  const registrar = (
    tx: Tx,
    evento: string,
    donde: { episodioId: string; actor: string; red?: Red },
    datos: unknown,
  ) =>
    tx.bitacora.agregar({
      ts: reloj.ahora().toISOString(),
      evento,
      origen: "v2",
      ...donde,
      datos,
    });

  async function exigirDescubiertos(video: string | null, portada: string | null) {
    const lista = await medios.listar();
    const encontrado = lista.videos.find((v) => v.ruta === video);
    if (video !== null && !encontrado) {
      throw new ErrorDominio("datos_invalidos", "Ese video no está entre los descubiertos.");
    }
    if (portada !== null && !lista.portadas.some((p) => p.ruta === portada)) {
      throw new ErrorDominio("datos_invalidos", "Esa portada no está entre las descubiertas.");
    }
    return encontrado;
  }

  async function crear(cuerpo: CuerpoCrearEpisodio, actor: string): Promise<EpisodioVista> {
    const video = await exigirDescubiertos(cuerpo.video, cuerpo.portada);
    if (!cuerpo.video.startsWith("out/")) {
      throw new ErrorDominio("datos_invalidos", "Los episodios nuevos salen de out/<NNN-slug>/.");
    }
    const videoSha256 = await hashDe(cuerpo.video);
    if (!video || videoSha256 === null) {
      throw new ErrorDominio("no_encontrado", "No existe el video.");
    }
    const id = await almacen.transaccion(async (tx) => {
      const existentes = await tx.episodios.listar();
      noEsRepetido(existentes, cuerpo.video);
      const { numero, nombre } = numeroNuevo(video.slug, existentes);
      const redes = Object.fromEntries(
        REDES.map((red) => {
          const publicacion: Publicacion = {
            red,
            titulo: red === "youtube" ? "" : null,
            texto: "",
            hashtags: [],
            fechaHora: null,
            estado: "borrador",
            idempotencyKey: claveIdempotencia(numero, red, videoSha256),
            ciclo: 1,
            idRemoto: null,
            url: null,
            ultimoError: null,
            nota: null,
          };
          return [red, publicacion];
        }),
      ) as Record<Red, Publicacion>;
      const episodio: Episodio = {
        id: `ep${String(numero).padStart(2, "0")}-${slugDeId(nombre)}`,
        numero,
        version: 1,
        video: cuerpo.video,
        videoSha256,
        portada: cuerpo.portada,
        fechaHora: cuerpo.fechaHora,
        madeForKids: true,
        aiDisclosure: true,
        aprobacion: null,
        redes,
      };
      await tx.episodios.insertar(episodio);
      await registrar(tx, "creacion", { episodioId: episodio.id, actor }, { video: cuerpo.video });
      return episodio.id;
    });
    return obtener(id);
  }

  async function editar(id: string, cuerpo: CuerpoEditarEpisodio, actor: string) {
    const previo = await almacen.leer((tx) => exigirEpisodio(tx, id));
    const videoNuevo = cuerpo.video !== undefined && cuerpo.video !== previo.video;
    const portadaNueva = cuerpo.portada !== undefined && cuerpo.portada !== previo.portada;
    if (videoNuevo || (portadaNueva && cuerpo.portada !== null)) {
      await exigirDescubiertos(
        videoNuevo ? (cuerpo.video ?? null) : null,
        portadaNueva ? (cuerpo.portada ?? null) : null,
      );
    }
    // Volver a elegir el mismo video actualiza su hash si el archivo cambió.
    // Si no cambia de video y el archivo falta, se pueden seguir editando los textos.
    let videoSha256: string | undefined;
    if (cuerpo.video !== undefined) {
      const hash = videoNuevo
        ? await hashDe(cuerpo.video, true)
        : await hashLegible(cuerpo.video, true);
      if (hash === null && videoNuevo) {
        throw new ErrorDominio("no_encontrado", "No existe el video.");
      }
      videoSha256 = hash ?? undefined;
    }

    const { cambios, invalidada } = await almacen.transaccion(async (tx) => {
      const actual = await exigirEpisodio(tx, id);
      const accion = { ...cuerpo, ...(videoSha256 === undefined ? {} : { videoSha256 }) };
      const nuevo = exigir(
        reglas.editar(actual, accion, { trabajosAbiertos: await tx.trabajos.abiertos(id) }),
      );
      if (nuevo === actual) return { cambios: [] as string[], invalidada: false };
      if (nuevo.video !== actual.video) {
        exigirMismoNumero(nuevo.video, actual);
        noEsRepetido(await tx.episodios.listar(), nuevo.video, id);
      }
      await tx.episodios.actualizar(nuevo, cuerpo.version);
      const resultado = {
        cambios: camposCambiados(actual, nuevo),
        invalidada: actual.aprobacion !== null,
      };
      await registrar(tx, "edicion", { episodioId: id, actor }, resultado);
      return resultado;
    });
    return { episodio: await obtener(id), cambios, invalidada };
  }

  async function aprobar(id: string, cuerpo: CuerpoAprobar, actor: string) {
    const previo = await almacen.leer((tx) => exigirEpisodio(tx, id));
    // Sin caché: lo que se firma es lo que hay ahora en el disco.
    const hashVideo = await hashDe(previo.video, true);
    const hashPortada = await hashDe(previo.portada, true);
    await almacen.transaccion(async (tx) => {
      const actual = await exigirEpisodio(tx, id);
      const nuevo = exigir(
        reglas.aprobar(
          actual,
          { ...cuerpo, por: actor },
          {
            trabajosAbiertos: await tx.trabajos.abiertos(id),
            huellaActual: calcularHuella(actual, hashVideo, hashPortada),
            videoExiste: hashVideo !== null,
            portadaExiste: hashPortada !== null,
            sha256Video: hashVideo,
            ahora: reloj.ahora(),
          },
        ),
      );
      await tx.episodios.actualizar(nuevo, cuerpo.version);
      await registrar(tx, "aprobacion", { episodioId: id, actor }, { huella: cuerpo.huella });
    });
    return obtener(id);
  }

  /** `marcar` y `restablecer`: cambian una red y cierran su trabajo incierto. */
  async function cambiarRed(
    id: string,
    red: Red,
    actor: string,
    cambio: {
      accion: (episodio: Episodio, contexto: reglas.ContextoRed) => reglas.Resultado;
      trabajoIncierto: Extract<EstadoTrabajo, "exito" | "descartado">;
      evento: string;
      datos: unknown;
      /** Antes de cambiar la red: p. ej. borrar el post programado en Zernio. */
      antes?: (previo: Episodio, abiertos: readonly Trabajo[]) => Promise<unknown>;
    },
  ): Promise<EpisodioVista> {
    const { previo, abiertosPrevios } = await almacen.leer(async (tx) => ({
      previo: await exigirEpisodio(tx, id),
      abiertosPrevios: await tx.trabajos.abiertos(id),
    }));
    // El borrado remoto va antes de la transacción local. Si esta falla (p. ej. conflicto de
    // versión), el post ya no existe en Zernio pero la red sigue `programado`: es recuperable,
    // el sondeo lo marca `error` («ya no existe») y se restablece de nuevo.
    const extra = await cambio.antes?.(previo, abiertosPrevios);
    const hashVideo = await hashDe(previo.video);
    const hashPortada = await hashDe(previo.portada);
    await almacen.transaccion(async (tx) => {
      const actual = await exigirEpisodio(tx, id);
      const abiertos = await tx.trabajos.abiertos(id);
      const nuevo = exigir(
        cambio.accion(actual, {
          trabajosAbiertos: abiertos,
          huellaActual: calcularHuella(actual, hashVideo, hashPortada),
        }),
      );
      await tx.episodios.actualizar(nuevo, actual.version);
      for (const trabajo of abiertos) {
        if (trabajo.red !== red || trabajo.estado !== "incierto") continue;
        await tx.trabajos.actualizar(trabajo.id, {
          estado: cambio.trabajoIncierto,
          terminadoEn: reloj.ahora().toISOString(),
        });
      }
      await registrar(
        tx,
        cambio.evento,
        { episodioId: id, red, actor },
        extra ? { ...(cambio.datos as object), ...(extra as object) } : cambio.datos,
      );
    });
    return obtener(id);
  }

  /**
   * Un post programado en Zernio se borra allí antes de restablecer, para poder crearlo otra vez.
   * Con una subida en curso no se toca nada: la regla de `restablecer` la rechaza.
   */
  async function cancelarRemoto(
    previo: Episodio,
    red: Red,
    abiertos: readonly Trabajo[],
  ): Promise<{ canceladoEnPlataforma: string } | undefined> {
    const publicador = publicadores?.[red];
    const publicacion = previo.redes[red];
    if (!publicador?.cancelar || publicacion.estado !== "programado" || !publicacion.idRemoto)
      return;
    if (abiertos.some((t) => t.red === red && ["pendiente", "en_curso"].includes(t.estado))) return;
    try {
      await publicador.cancelar(publicacion.idRemoto);
    } catch (error) {
      const mensaje = sinRutas(ocultar((error as Error).message, entorno));
      throw new ErrorDominio("bloqueado", `No se pudo borrar el post programado: ${mensaje}`);
    }
    return { canceladoEnPlataforma: publicacion.idRemoto };
  }

  async function exigirEliminable(tx: Tx, id: string): Promise<Episodio> {
    const episodio = await exigirEpisodio(tx, id);
    const motivo = reglas.motivoNoEliminable(episodio, await tx.trabajos.abiertos(id));
    if (motivo) throw new ErrorDominio("bloqueado", motivo);
    return episodio;
  }

  async function eliminar(id: string, actor: string): Promise<{ id: string; numero: number }> {
    await almacen.leer((tx) => exigirEliminable(tx, id));
    await almacen.respaldar("antes-de-eliminar");
    return almacen.transaccion(async (tx) => {
      // Se vuelve a validar: pudo empezar una subida mientras se respaldaba.
      const actual = await exigirEliminable(tx, id);
      // Sin la fila `aceptado`, `lista.ts` vuelve a admitir la carpeta regenerada de `out/`.
      for (const e of await tx.entrantes.listar()) {
        if (e.estado === "aceptado" && (e.id === actual.id || e.numero === actual.numero)) {
          await tx.entrantes.eliminar(e.id);
        }
      }
      await tx.episodios.eliminar(actual.id);
      const { numero, video } = actual;
      await registrar(tx, "eliminacion", { episodioId: actual.id, actor }, { numero, video });
      return { id: actual.id, numero };
    });
  }

  return {
    obtener,
    listar,
    crear,
    editar,
    aprobar,
    eliminar,
    marcar: (id: string, red: Red, cuerpo: CuerpoMarcar, actor: string) =>
      cambiarRed(id, red, actor, {
        accion: (episodio, contexto) => reglas.marcar(episodio, { red, ...cuerpo }, contexto),
        trabajoIncierto: "exito",
        evento: "estado-red",
        datos: cuerpo,
      }),
    restablecer: (id: string, red: Red, actor: string) =>
      cambiarRed(id, red, actor, {
        accion: (episodio, contexto) =>
          reglas.restablecer(episodio, { red, confirmado: true }, contexto),
        trabajoIncierto: "descartado",
        evento: "restablecimiento",
        datos: {},
        antes: (previo, abiertos) => cancelarRemoto(previo, red, abiertos),
      }),
  };
}

export type CasosEpisodios = ReturnType<typeof crearCasosEpisodios>;
