# Orquestación

> **Estado:** cerrado el 2026-12-14 (F1–F7 y pulido de F7 completados). El seguimiento activo continúa en `PLAN.md`; las reglas vigentes del repo están en `AGENTS.md`.

## Reglas permanentes

- `../content-creator` y `../video-publisher` son de **solo lectura**. Las pruebas no los leen: usan datos sintéticos. Ningún worker arranca la app contra `../content-creator`.
- **Publicación apagada** por defecto (`VP_PUBLICACION=desactivada`). Ningún worker define `VP_PUBLICACION=real`.
- **Sin secretos:** hay credenciales reales en las variables de Windows. Prohibido listar o imprimir el entorno y leer `.env*` (salvo `.env.example`).
- No instalar nada global; dependencias con versión exacta.
- Los workers **no hacen `git commit` ni `git push`**: un revisor independiente aprueba y el coordinador hace el commit local. Nunca push.
- UI, mensajes, comentarios e identificadores de dominio en español (identificadores sin acentos ni ñ).
- Cada fase termina con `npm run verificar` en verde, sin pruebas omitidas, y este archivo actualizado.

## Estado

| Fase | Estado | Implementó | Revisó | Commit |
|---|---|---|---|---|
| F1 — Cimientos y dominio puro | aprobada | Claude Sonnet 5.5 | Claude Sonnet (ctx_f803888e9430) | 216f48b |
| F2 — Datos, medios, importación y corte | aprobada | Claude Sonnet 5.5 | Claude Sonnet (ctx_184715c4dd10 / ctx_ac361773b8da) | 5c16512 |
| F3 — API HTTP segura | aprobada | Claude Sonnet 5.5 | Claude Sonnet (ctx_443293fced54 / ctx_79438a9f6310) | 2fed6ec |
| F4 — Publicación | aprobada | Claude Sonnet 5.5 | Claude Sonnet (ctx_a597876b3d26 / ctx_8794cdddfa60) | 232f0ab |
| F5 — Frontend: base y Estudio | aprobada | Claude Sonnet 5.5 | Claude Sonnet (ctx_5c61fa3a6694) | f0a16ef |
| F6 — Frontend: Panel, Actividad, Conexiones | aprobada | Claude Sonnet 5.5 | Claude Sonnet (ctx_28d767a76f02) | 9c034f8 |
| F7 — Endurecimiento, LAN y entrega | aprobada | Claude Sonnet 5.5 | Claude Sonnet (ctx_87e36f37eaa6) | ver git log |

## Bitácora de fases

### Fase 1 — 2026-12-08

- Hecho / archivos clave:
  - Base: `package.json`, `package-lock.json`, `tsconfig.json`, `biome.json`, `vitest.config.ts`, `.gitattributes`, `.gitignore`, `.env.example`.
  - Reglas puras: `src/compartido/{redes,tipos,fechas,contadores,validacion,estados,esquemas}.ts`.
  - Servidor: `src/server/config.ts`, `src/server/dominio/{huella,errores,resumen}.ts`, `src/server/seguridad/ocultar.ts`, `src/server/puertos/{entorno,reloj}.ts`.
  - Pruebas: `tests/apoyo/{guardia,fabricas}.ts`, `tests/unit/{huella,contadores,validacion,fechas,estados,resumen,ocultar,config,esquemas,guardia}.test.ts`.
- Verificación:
  - `npm ci && npm run verificar` → Biome 30 archivos sin avisos; `tsc --noEmit` sin errores; Vitest 10 archivos, 294 pruebas pasadas, 0 fallidas, 0 omitidas.
  - `node -e "import('./src/server/dominio/huella.ts').then(m=>console.log(typeof m.calcularHuella))"` → `function`.
- Revisión independiente (Claude Sonnet, `task_4536833249f9` / `ctx_f803888e9430`): **APROBADA**, 0 bloqueantes, 5 menores; 294/294 pruebas en verde; mutaciones en `huella.ts`, `estados.ts` y `validacion.ts` verificadas y restauradas.
- Desviaciones del plan y motivo: `biome.json` ignora además `*.md` (Biome 2.6 formatea Markdown y cada edición de las tablas de este archivo rompería `lint`). Decisiones tomadas donde el plan no concretaba (**para revisar**):
  1. `ErrorDominio` vive en `compartido/tipos.ts` (porque `estados.ts` lo devuelve); `server/dominio/errores.ts` lo reexporta y añade `ESTADO_HTTP`, `ConflictoVersion`, `RutaProhibida`.
  2. Las funciones de `estados.ts` no tocan `version`: la incrementa el almacén (F2).
  3. `editar` sin cambios devuelve el mismo objeto. Cambiar de video exige pasar `videoSha256`.
  4. En `marcar`/`restablecer`, «sin trabajo pendiente/en_curso» se aplica **a la red afectada**; en `editar`/`aprobar`, a todo el episodio. `marcar` limpia `ultimoError`.
  5. `aprobar` no exige archivo de portada si `portada` es `null`.
  6. `contar` en YouTube devuelve el límite más ajustado (en la práctica, bytes). Los hashtags se unen entre sí con un espacio.
  7. Resumen: gravedad crítica = `incierto`, `fallo`, `aprobacion_invalida`, `medio_faltante`; info = `version_nueva_video`; el resto, atención. `proxima` = próxima fecha futura en `programado`. Hueco = día sin ninguna publicación de esa red, en cualquier estado, desde hoy.
  8. `ocultar(texto, entorno)` recibe el entorno como parámetro (no lee `process.env`); `ocultarDatos` recorre estructuras.
  9. `VP_SIMULADOR_GUION` fuera del modo `simulador` es error de configuración.
  10. `vitest.config.ts` solo define el proyecto `node`; el proyecto `web` (jsdom) llega con F5.
- Pendientes para la siguiente fase:
  - Siguiente paso exacto: **Fase 2 — Datos, medios, importación y corte**.
  - En F2/F4, los casos de uso deben pasar el trabajo `incierto` a `exito` (tras `marcar`) o `descartado` (tras `restablecer`).
  - Menores de la revisión de F1, a atender o decidir antes de F3/F4:
    1. `vitest.config.ts:12`: agregar prueba que verifique `setupFiles` sin importar manualmente `guardia.ts`.
    2. `src/server/seguridad/ocultar.ts:25`: cubrir token sin dígitos en arreglo JSON (`["Authorization","Bearer ..."]`).
    3. `src/server/seguridad/ocultar.ts:39`: cubrir codificación URL con hexadecimales en minúscula (`%2f`).
    4. `src/server/config.ts:91`: no aplicar `trim()` destructivo a `VP_ACCESO_CLAVE` o sincronizar su manejo con `ocultar()`.
    5. `src/server/dominio/resumen.ts` (`version_nueva_video`): decidir antes de F3 si la clave debe incluir la versión del video.

### Fase 2 — 2026-12-08

- Hecho / archivos clave:
  - Scripts `importar`, `corte`, `exportar` (sin dependencias nuevas).
  - Puertos `src/server/puertos/{almacen,medios}.ts`; almacén `src/server/almacen/{migraciones,sqlite}.ts`; medios `src/server/medios/disco.ts`; vista `src/server/dominio/vista.ts`.
  - Casos `src/server/casos/{importar-v1,exportar-v1,corte,hashes,rutas-protegidas}.ts`; CLI `src/server/cli/{importar,corte,exportar,comun}.ts`.
  - Pruebas `tests/apoyo/{raiz,cli}.ts`, `tests/integracion/{almacen.contrato,sqlite.test,medios.test,importar.test,corte.test}.ts`, `tests/unit/guardia-setup.test.ts`.
- Verificación:
  - `npm run verificar` → Biome 53 archivos sin avisos; `tsc --noEmit` sin errores; Vitest 15 archivos, 399 pruebas pasadas, 0 fallidas, 0 omitidas (384 antes de las correcciones de revisión).
  - CLI como procesos hijo (`--import` guardia + `tests/apoyo/cli.ts`, `entornoLimpio()`, raíz temporal) y junction en Windows: ejecutadas y en verde.
  - `content-creator` y `video-publisher` sin cambios (mismos SHA-256 y `git status` antes y después).
- Revisión independiente (`ctx_184715c4dd10`): **CAMBIOS** (1 bloqueante, 4 menores; desviaciones 1–7 y 9 aceptadas). Correcciones (reintento 1/2):
  - B1: `rutas-protegidas.ts` resuelve con `realpath` el ancestro existente más profundo del destino y la raíz antes de comparar (más `dev`/`ino`); rechaza enlaces colgantes. Los CLI comprueban `VP_DATOS`, `respaldos/` y el archivo de la base; el corte, `respaldos/` y su carpeta. Pruebas con junctions a subcarpeta y raíz (`exportar`, `VP_DATOS`, respaldos, corte).
  - m1: pruebas de WAL (cabecera del archivo), claves foráneas y copia con SHA-256 distinto (el modo no cambia).
  - m2: `corte --confirmar` sin base previa se rechaza (desviación 8 corregida).
  - m3: al renumerar se actualiza el mapa de números; se planean primero los existentes y se escriben las actualizaciones antes que las altas. Una cadena de renumeraciones entre episodios existentes puede dar aún conflicto en la primera pasada, según su orden.
  - m4: `carpetasProtegidas()` (contenido, `../video-publisher` del repositorio y hermana del contenido) se aplica dentro de `confirmarCorte`.
- Re-revisión independiente (`ctx_ac361773b8da`), veredicto final: **APROBADA**, 0 bloqueantes, 0 hallazgos nuevos, 399/399 pruebas en verde, 7 mutaciones verificadas y restauradas; B1 y m1–m4 cerrados.
- Menores de la revisión de F1:
  1. Corregido: `tests/unit/guardia-setup.test.ts` no importa la guardia y se relanza con variables inventadas.
  2. Corregido: token sin dígitos en arreglo JSON.
  3. Corregido: escapes URL en minúscula (todo en mayúsculas o todo en minúsculas; no se cubre la mezcla).
  4. Corregido: `VP_ACCESO_CLAVE` ya no se recorta (solo espacios = no definida).
  5. Resuelto en F3: la clave de `version_nueva_video` incluye la versión (ver bitácora de F3).
- Desviaciones del plan e interpretaciones (**para revisar**):
  1. `planear(origen, tx)` en vez de `planear(raiz, tx)`: `leerOrigen(raiz)` lee el disco fuera de la transacción (§5.1 lo prohíbe dentro). `aplicar(plan, almacen, reloj)` replanifica y lanza `plan_obsoleto` si cambió.
  2. La fila «en la plataforma gana v1» solo actúa si v1 cambió desde la última importación; si no, un `restablecer` hecho en v2 se desharía en cada importación (el candado D2 de F4 sigue protegiendo).
  3. Un trabajo abierto vuelve conflicto cualquier cambio de esa red (o del contenido, si es de cualquier red), no solo en la fila de plataforma.
  4. Si el contenido queda en conflicto, un «aprobado» de v1 que no esté en plataforma también es conflicto (evita red aprobada sin aprobación).
  5. Número de episodio ya usado en v2 → conflicto, no se importa.
  6. `soloLectura` = hay algo en plataforma **o** trabajo abierto. `siguientePaso`: lo que solo queda por Instagram o buzón de TikTok es `manual`.
  7. Añadidos fuera de la lista: `casos/hashes.ts`, `casos/rutas-protegidas.ts`, `cli/comun.ts`, `tx.bitacora.clavesOrigen()`, `almacen.respaldar()`, `esRutaDeMedio()` en el puerto de medios.
  8. Sin base previa, `importar` (vista), `corte` y `exportar` no crean nada en disco. La base es `data/video-publisher.sqlite`. Los CLI rechazan `VP_DATOS` dentro de `content-creator` o `video-publisher`.
  9. `exportar` escribe `portada.archivo: null` (con aviso) si no hay portada; el `ciclo` y las fechas por red no existen en v1.
- Pendientes para la siguiente fase:
  - Siguiente paso exacto: **Fase 3 — API HTTP segura**.
  - Nota del revisor para F3: `POST /api/importacion` debe volver a llamar `leerOrigen` y comparar el digest antes de `aplicar`.

### Fase 3 — 2026-12-08

- Hecho / archivos clave:
  - Dependencias exactas: `fastify@5.12.8`, `@fastify/{helmet@13.2.1,rate-limit@11.3.0,static@11.0.0,cookie@11.1.5}`; scripts `servidor` y `start`.
  - `src/server/{app,main}.ts`, `puertos/sesion.ts`, `seguridad/{origen,sesiones,sin-rutas}.ts`, `casos/{episodios,reprogramar}.ts`, `http/{comun,rango,rutas-sesion,rutas-episodios,rutas-resumen,rutas-importacion,rutas-medios}.ts`.
  - Pruebas: `tests/apoyo/{app,servidor}.ts`, `tests/integracion/{api-episodios,api-reprogramar,api-sincronizacion,api-proceso,medios-http,seguridad}.test.ts`.
  - Sin `simular`, `publicar`, `trabajos` ni `conexiones` (F4).
- Verificación:
  - `npm ci && npm run verificar` → Biome 76 archivos sin avisos; `tsc --noEmit` sin errores; Vitest 21 archivos, 472 pruebas pasadas, 0 fallidas, 0 omitidas.
  - `api-proceso.test.ts`: `main.ts` real responde `/api/salud`, la segunda instancia sale con 1 por `servidor.lock`, candado muerto reemplazado, puerto ocupado y apagado ordenado.
  - 500 forzado: secreto, cookie, consulta y rutas absolutas ausentes de respuesta y log.
  - Mutaciones temporales (digest de importación, hash sin caché, control de sesión, fecha pasada): cada una hace fallar una prueba; restauradas.
- Desviaciones del plan e interpretaciones (**para revisar**):
  1. Archivos fuera de la lista: `seguridad/sin-rutas.ts`, `http/comun.ts`, `tests/apoyo/servidor.ts`.
  2. Códigos de error no nombrados en §6: `cuerpo_demasiado_grande` (413), `tipo_no_soportado` (415), `demasiados_intentos` (429). El límite de login cuenta todos los intentos, también los correctos.
  3. Clave de `version_nueva_video` con sufijo `:vN`, añadido en `rutas-resumen.ts` sin tocar `dominio/resumen.ts`.
  4. Crear episodio: `madeForKids` y `aiDisclosure` en `true`; un video ya usado da 409 `bloqueado`; el slug del id se normaliza.
  5. Reprogramar: en `secuencia` los bloqueados no ocupan hueco; los episodios sin cambio van a `omitidos` y no se invalidan; un id inexistente es 404 y uno repetido 400; la fecha pasada rechaza también la simulación.
  6. Una fila con ruta de medio no permitida se muestra con `video`/`portada` vacíos (`/media` responde 403). Las rutas absolutas en errores, bitácora, notas y pilas del log se sustituyen por `[ruta]`.
  7. `POST /api/importacion` vuelve a leer `cola.json`, compara el digest, respalda la base y aplica; la respuesta resume el plan (sin datos de origen).
  8. Un `servidor.lock` ilegible no se reemplaza. En Windows las pruebas disparan `SIGINT` desde la precarga (no hay señales entre procesos).
- Revisión independiente (`ctx_443293fced54`): **CAMBIOS** (1 bloqueante, 7 menores; 12 mutaciones; las 8 desviaciones aceptables, con `m1`). Correcciones (reintento 1/2):
  - B1: el 500 forzado pone el secreto antes de la ruta (antes `sinRutas` lo borraba con ella) y una prueba nueva cubre un secreto en la URL.
  - m1: `PUT` a un video que ya usa otro episodio responde 409 `bloqueado`, comprobado dentro de la transacción.
  - m2: solo se exige el archivo cuando el video cambia; reenviar el mismo, ausente, permite editar textos y conserva su hash.
  - m3: `nota`, `ultimoError` y el error del trabajo pasan por `ocultar()` en la vista.
  - m4: en las vistas y el resumen, un fallo de lectura (`ENOENT`, `EBUSY`, `EACCES`…) cuenta como archivo ausente; aprobar sigue sin tolerarlo.
  - m5: con `VP_HOST=::1` se admite `[::1]:puerto` y el arranque anuncia la dirección enlazada (las comodín se muestran como `127.0.0.1`).
  - m6: la regex del log detecta también `\`.
  - m7: el candado muerto solo se borra con el turno exclusivo `servidor.lock.reemplazo`, releyéndolo antes. Si un arranque muere con el turno tomado, hay que borrar ese archivo a mano (lo dice el mensaje).
  - Verificación: `npm run verificar` → Biome 76 archivos sin avisos; `tsc --noEmit` sin errores; Vitest 21 archivos, 487 pruebas pasadas, 0 fallidas, 0 omitidas. Mutaciones de B1, m1–m5 y m7: todas hacen fallar alguna prueba; restauradas.
- Re-revisión independiente (`ctx_79438a9f6310`), veredicto final: **APROBADA**, 0 bloqueantes, 487/487 pruebas en verde, B1 y m1–m7 cerrados; 11 mutaciones verificadas y restauradas.
- Pendientes para la siguiente fase:
  - Siguiente paso exacto: **Fase 4 — Publicación, trabajos y conexiones**.
  - F4: añadir `rutas-publicacion` y `rutas-conexiones` en `app.ts`, y recuperación y trabajador en `main.ts` (orden: candado → migrar → recuperar → escuchar → trabajador).

### Fase 4 — 2026-12-08

- Hecho / archivos clave (sin dependencias nuevas):
  - Puerto `src/server/puertos/publicador.ts`; adaptadores `src/server/publicadores/{http,youtube,facebook,instagram,tiktok,simulado,indice}.ts`.
  - Casos `src/server/casos/{publicar,trabajador,conexiones}.ts`; `seguridad/entorno-windows.ts`; rutas `http/{rutas-publicacion,rutas-conexiones}.ts`.
  - `app.ts` y `main.ts` (candado → migrar → recuperar → escuchar → trabajador; apagado ordenado).
  - Pruebas: `tests/apoyo/{plataformas,publicacion,simulador}.ts`, `tests/unit/publicadores.test.ts`, `tests/integracion/{publicar,trabajador,caida,conexiones}.test.ts`.
- Verificación:
  - `npm run verificar` → Biome 101 archivos sin avisos; `tsc --noEmit` sin errores; Vitest 26 archivos, 707 pruebas pasadas, 0 fallidas, 0 omitidas (487 al empezar; 693 en la entrega original). Repetida varias veces sin inestabilidad.
  - `caida.test.ts` (proceso `main.ts` real, matado con SIGKILL): tras el punto → `incierto` sin nada nuevo; antes del punto → `fallido` reintentable.
  - 11 mutaciones temporales en la entrega original (punto en los 4 adaptadores, host de subida, idempotencia, candado D2, hash sin caché, recuperación, persistencia del punto, registro fuera de `real`). La revisión independiente halló que tres de ellas (hash sin caché, persistencia del punto y el punto en los trozos de TikTok) **no** hacían fallar ninguna prueba; la frase original «todas hacen fallar alguna prueba» era incorrecta. Corregido en el reintento 1/2 (abajo).
  - `content-creator` y `video-publisher` sin cambios (mismos HEAD, `git status` y SHA-256 de `cola.json` y `bitacora.jsonl`).
  - Los adaptadores solo se han probado contra plataformas falsas: nunca contra las reales.
- Desviaciones del plan e interpretaciones (**para revisar**):
  1. Archivos fuera de la lista: `dominio/elegibilidad.ts`, `publicadores/{comun,meta}.ts`, `tests/apoyo/{publicacion,simulador}.ts`; `variablesDe`/`faltantesDe` en `puertos/entorno.ts`. La prueba de F3 «no hay endpoints de publicación todavía» se sustituyó.
  2. Fecha no elegible, credenciales ausentes y candado D2 **omiten esa red** (con motivo) y las demás siguen; si no queda ninguna, 409 `bloqueado` con `detalles.omitidas`. Instagram pedido junto a otras redes se omite solo.
  3. El candado D2 coincide por id **o por el mismo `videoSha256`** (más estricto que el plan).
  4. `Idempotency-Key`: el cuerpo comparado es episodio, redes (sin orden ni repetidos), `inmediato` y `huella`. Solo se recuerdan las peticiones que crearon trabajos; al repetirlas, las omitidas llevan un motivo genérico.
  5. `desactivada` y `simulador` no instancian los publicadores reales (la simulación usa funciones puras de cada módulo). `crearApp` exige ahora `publicadores` y `lectorEntorno`. El simulador no pide credenciales y alcanza el punto tras sus 4 avances.
  6. Los errores de plataforma solo incluyen los campos de error conocidos, sin URL ni credenciales, recortados a 300 caracteres.
  7. El lector de Windows (solo `real` en win32) escribe lo leído en `process.env`, para que `ocultar()` cubra los valores nuevos.
  8. TikTok: las variables «obligatorias» dependen de la vía en uso (access token solo, o las tres de renovación).
  9. Al apagar, si el trabajo no acaba en 30 s se aborta (queda `fallido` o `incierto` según el punto) con 5 s de gracia.
  10. Algunas pruebas usan `modo: "real"` en objetos de configuración en memoria, siempre con destinos en `127.0.0.1` y la guardia activa; ningún proceso definió `VP_PUBLICACION=real`.
- Correcciones de la revisión independiente (reintento 1/2):
  - B1: prueba con `AlmacenMedios` envuelto (mtime y tamaño fijos) y bytes alterados entre encolar y ejecutar → `fallido` sin red. Mutación `huellaDeDisco(..., true→false)` → falla.
  - B2: pruebas de que `puntoSinRetorno` no resuelve hasta terminar su transacción y de que, si esa transacción falla, la petición irreversible nunca sale. Mutación `await` → `void` → fallan ambas.
  - m1: TikTok, fallo en trozo no final → `ErrorPublicacion("seguro")` sin punto. Mutaciones (punto antes de cada trozo; trozo no final como `incierto`) → fallan.
  - m2: en `simular`, una red rechazada u omitida ya no figura `listo` (check fallido con el motivo). Quitar el check → falla.
  - m3 (conocido, sin cambio): si el disco se llena al cerrar, el trabajo queda `en_curso` hasta reiniciar; la recuperación lo resuelve y no hay riesgo de doble envío.
  - Mutaciones comprobadas en este reintento: 5, todas detectadas y restauradas. La correspondencia con las etiquetas M2/M5/M9 del revisor es una inferencia (M2≈B1, M5≈B2, M9≈m1).
  - Verificación: 26 archivos, 707 pruebas en verde.
- Pendientes para la siguiente fase:
  - Re-revisión independiente (`ctx_a597876b3d26` / `ctx_8794cdddfa60`), veredicto final: **APROBADA**, 0 bloqueantes, 707/707 pruebas en verde; B1, B2, m1, m2 y m4 cerrados (mutaciones M2, M5, M9a, M9b y m2 verificadas y restauradas por hash).
  - Estado de F4: **aprobada** (su commit se anotará en F5, §9 del plan).
  - Siguiente paso exacto: **Fase 5 — Frontend: base visual y Estudio**.

### Fase 5 — 2026-12-09 (aprobada; commit `f0a16ef`)

- Hecho / archivos clave (dependencias de F5 con versión exacta; no se ejecutó `playwright install`):
  - Configuración: `vite.config.ts` (raíz `src/web`, salida `dist/web`, proxy `/api` y `/media` a 8790), `vitest.config.ts` (proyectos `node` y `web`/jsdom, ambos con `guardia.ts` en `setupFiles`), `playwright.config.ts` (`channel: 'msedge'`, `workers: 1`, `escritorio` 1440×900, `tablet` 820×1180, `movil` 390×844 táctil), `biome.json` (`css.parser.tailwindDirectives`).
  - Base visual: `src/web/{index.html,estilos.css,main.tsx,rutas.tsx}`, `public/{tema.js,icono.svg}`, `api/{tipos,cliente,consultas}.ts`, `ui/{Marco,Boton,Campo,Insignia,Dialogo,Avisos,IconoRed,Vacio,Esqueleto,Tema}.tsx`, `paginas/{Actividad,Conexiones,Entrar}.tsx` (Actividad y Conexiones son vistas base; se completan en F6).
  - Estudio: `src/web/estudio/{PaginaEstudio,ListaEpisodios,VistaPrevia,EditorRed,Contador,BarraAcciones,SelectorMedios,DialogoAprobar,DialogoPublicar,DialogoMarcar,DialogoRestablecer,DialogoSimulacion,DialogosBorrador}.tsx`, `{useBorrador,siguientePaso,formulario,borradorLocal,copiar,refrescar}.ts`.
  - Pruebas: `tests/web/{apoyo,contador,siguiente-paso,estudio-borrador,estudio-acciones}`, `tests/apoyo/{web-setup,raiz-real}.ts`, `tests/e2e/{servidor,fixtures}.ts`, `tests/e2e/{estudio,visual}.spec.ts`.
- Verificación (resultados reales):
  - `npm ci && npm run verificar` → 0 vulnerabilidades; Biome 156 archivos sin avisos; `tsc --noEmit` sin errores; Vitest **30 archivos, 751 pruebas pasadas**, 0 fallidas, 0 omitidas (707 de F4 + 44 del proyecto `web` en 4 archivos); `vite build` correcto (sin scripts en línea en `dist/web/index.html`).
  - `npm run e2e` → **25 pruebas pasadas**, 0 fallidas, 0 omitidas, 0 reintentos (escritorio 11, tablet 7, móvil 7). El vigilante automático (`console.error`, `pageerror`, respuesta ≥ 500) no registró nada.
  - `grep -rnE "\b(alert|confirm|prompt)\(" src/web` → vacío; sin `maxLength` en `src/web`; sin `.skip/.only/.todo`, `any` ni supresiones de TypeScript. Las únicas supresiones de Biome llevan justificación (!important de movimiento reducido, `<video>` sin pista de subtítulos, SVG decorativo).
  - `scrollWidth <= innerWidth` comprobado en `/estudio/:id` (borrador y solo lectura), `/actividad`, `/conexiones` y `/entrar` a 1440, 820 y 390 px (tamaño del proyecto) y a 360 px (en los tres proyectos). En móvil, ningún botón, enlace, selector o campo mide menos de 44 px.
  - Mutaciones temporales (restauradas): quitar la guarda del doble envío y el `cargando` del botón → falla la prueba del doble clic (quitar solo una de las dos barreras no la hace fallar: son redundantes); quitar la condición `sucio` del `beforeunload` → falla (tras añadir el caso «volver al texto original»).
  - `../content-creator` sin cambios (`git status` vacío, HEAD `d8116ba`); `../video-publisher` solo tiene su `ORQUESTACION.md` sin seguimiento, anterior a esta fase.
- Inspección visual (Read de `test-results/visual/`: `estudio-{escritorio,tablet,movil}-{claro,oscuro}.png`, más `-final` tras bajar hasta el final y `estudio-solo-lectura-*`; 24 archivos): jerarquía y contraste correctos en ambos temas; barra fija sobre la navegación inferior en móvil; vista previa 9:16 sin bandas negras; sin recortes ni desbordes. Defectos hallados y corregidos: el video quedaba con bandas negras en tablet (caja de alto fijo → ahora el ancho sale del alto máximo); la pestaña/botón activo era invisible en tema claro (fondo `elevada` = superficie → ahora `fondo`); `<summary>` de «Cambiar video o portada» de 32 px en móvil y sin indicador. Las capturas `fullPage` mostraban la barra fija a mitad de página (artefacto de la captura): se cambió a captura de ventana arriba y abajo.
- Desviaciones del plan e interpretaciones (**para revisar**):
  1. Archivos fuera de la lista: `estudio/{formulario,borradorLocal,copiar,refrescar}.ts`, `estudio/DialogosBorrador.tsx` (salida con cambios y conflicto 409) y `tests/web/apoyo.tsx`. `Dialogo` admite `acciones` extra para el diálogo de tres salidas.
  2. `siguientePaso` añade el paso `subiendo` («Subiendo…», no accionable) para no mostrar «Todo listo» mientras hay una subida; se apoya en `EpisodioVista.siguientePaso` del servidor y en la validación local.
  3. «Programar / Subir»: Instagram va en un bloque aparte, excluyente con las demás redes (el servidor exige `redes: ["instagram"]` con `inmediato`). El botón de confirmar se habilita solo si la simulación devuelve `publicable`.
  4. Si el contenido sigue sucio tras un refresco que lo vuelve solo lectura, se ofrece solo descartar; con 409, «Mantener lo mío» reintenta de inmediato sobre la versión más reciente.
  5. El borrador local no se escribe mientras haya un borrador anterior pendiente de decidir (recuperar o descartar), para no pisarlo.
  6. `/estudio` sin id redirige al primer episodio; el id de episodio es el único que bloquea la navegación (cambiar de `?red=` no).
  7. `SelectorMedios` usa `/api/descubrimiento` solo para ofrecer otras versiones del video del mismo episodio y las portadas; crear episodios nuevos queda para F6.
  8. En el E2E el modo es `convivencia` (por defecto) con medios con hash distinto por episodio (si no, el candado D2 bloquearía por `videoSha256` repetido); las fechas de la raíz sintética están en 2030, así que Facebook (≤ 29 días) queda fuera y el recorrido sube YouTube y TikTok.
  9. La sesión caducada (`sin_sesion`) lleva a `/entrar` desde `QueryCache.onError`; el borrador local no se toca. Las pruebas específicas son de F6.
- Revisión independiente (`task_99b3568b6d81` / `ctx_5c61fa3a6694`), coordinada por Claude Opus: **APROBADA**, 0 bloqueantes, 5 menores; `verificar` 751/751 y `e2e` 25/25 repetidos por el revisor; 8 mutaciones restauradas (sha256 idéntico): doble envío (solo falla quitando ambas barreras), `beforeunload`, 409, `siguientePaso` (×2) y contador detectadas. Desviaciones 1–9 aceptadas (9 condicionada a que F6 pruebe la sesión caducada).
- Menores a atender en F6/F7:
  1. `src/web/estudio/EditorRed.tsx:64`: `href={publicacion.url}` sin filtro de esquema en cliente (el servidor y la CSP ya lo cubren); añadir `/^https?:\/\//` en cliente y en `importar-v1`.
  2. `src/web/estudio/DialogoAprobar.tsx:27`: sin guarda `ref` contra doble envío ni prueba de doble clic en Aprobar.
  3. `tests/web/siguiente-paso.test.tsx:16-47`: la prueba exhaustiva es un oráculo espejo del código; sustituir por tabla explícita.
  4. `DialogoPublicar.tsx:68`: cada barrera del doble envío no se prueba por separado (aceptado, documentado).
  5. E2E depende de `ffmpeg` en PATH y de Edge: documentarlo en `README.md` (F7).
- Pendientes para la siguiente fase:
  - Siguiente paso exacto: **Fase 6 — Frontend: Panel, Actividad y Conexiones** (su commit anotará el de F5).

### Fase 6 — 2026-12-09 (aprobada; commit `9c034f8`)

- Hecho / archivos clave:
  - Panel (`/`): `src/web/panel/{calendario,filtros}.ts` (puros: mes CDMX, semanas, chips, filtros en URL, tramos de huecos, filas de matriz), `{Kpis,Alertas,Filtros,Matriz,Calendario,DialogoReprogramar,PaginaPanel}.tsx`. KPIs por red, alertas accionables con descarte, Matriz (tabla en escritorio, tarjetas en móvil), Calendario mensual (rejilla / agenda en móvil), filtros `vista/red/estado/q/mes` en la URL, reprogramación masiva (vista previa → aplicar; plan obsoleto recalcula).
  - Notificaciones: `src/web/ui/{CentroNotificaciones,useMovil}.tsx|ts` (Popover; anuncios `aria-live` al terminar trabajos).
  - Actividad: `src/web/paginas/{Actividad.tsx,frasesBitacora.ts}` (bitácora v1+v2, cursor, filtros). Conexiones: `src/web/paginas/Conexiones.tsx`, `src/web/conexiones/{TarjetaRed,Sincronizacion,Descubrimiento}.tsx`; creación de episodios nuevos en `src/web/estudio/DialogoNuevoEpisodio.tsx`.
  - Infraestructura: `src/web/api/{cliente,consultas,tipos,clienteConsultas}.ts`, `rutas.tsx`, `main.tsx`, `ui/Marco.tsx`, `paginas/Entrar.tsx` (redirige a `/`), `estudio/useBorrador.ts`.
  - Pruebas: `tests/web/{panel-puro.test.ts,panel,actividad,conexiones,notificaciones,sesion-caducada}.test.tsx` (+ `apoyo.tsx`, `siguiente-paso`, `estudio-acciones`), `tests/e2e/{panel,actividad,conexiones}.spec.ts`, `fixtures.ts`, `servidor.ts` (16 episodios), `visual.spec.ts` ampliado.
- Verificación (resultados reales):
  - `npm ci && npm run verificar` → 0 vulnerabilidades; Biome 182 archivos sin avisos; `tsc --noEmit` sin errores; Vitest **36 archivos, 910 pruebas pasadas**, 0 fallidas, 0 omitidas (713 `node` + 197 `web`).
  - `npm run e2e` → **87 pasadas**, 0 fallidas, 0 omitidas (escritorio 39, tablet 24, móvil 24). Sin `console.error`, `pageerror` ni respuestas ≥ 500.
  - Sin `.skip/.only/.todo`, `any`, `alert/confirm/prompt` ni `maxLength` en `src/web` (las únicas coincidencias son cadenas de prueba `javascript:alert(1)`). Sin desborde horizontal y controles táctiles ≥ 44 px en móvil en `/`, `/?vista=calendario`, `/actividad`, `/conexiones`, `/entrar`, `/estudio/:id`.
  - Mutaciones temporales (todas restauradas y detectadas): `tramosDeHuecos` (día consecutivo), `aParams` (estado; vista), filtro `ENLACE_WEB` en `EditorRed` y en `importar-v1`, barrera `enCurso` de `DialogoAprobar` y de `DialogoReprogramar`, `plan_obsoleto`, blocker sin excepción a `/entrar`, redirección por `sin_sesion` en `cliente.ts`, `diaDeSemana` del calendario. Las dos barreras `enCurso` sobrevivían con `dblClick` (el botón se deshabilita entre clics): las pruebas ahora hacen dos `click()` dentro de un mismo `act` y la mutación falla.
  - Flakiness conocida: en corridas muy frías o con la máquina cargada han fallado pruebas por tiempo (8 en `node` y 1 en `web` en una corrida justo tras `npm ci`; ambas repitieron en verde). Se subió `testTimeout` del proyecto `web` a 20 s y `asyncUtilTimeout` a 5 s; la prueba de `sin_sesion` por consulta tenía una carrera real (esperaba el volcado del borrador antes de pintar `/entrar`) y se corrigió.
  - `../content-creator` y `../video-publisher` de solo lectura: no se escribió nada en ellos.
- Inspección visual (Read de `test-results/visual/`: panel, panel-calendario, actividad, conexiones, entrar, notificaciones; 3 tamaños × 2 temas, más `-final`): jerarquía y contraste correctos. Defectos hallados y corregidos: cientos de filas de huecos por la distancia entre hoy (2026-12) y los datos (2030) → huecos agrupados en tramos («mié 9 dic – jue 10 ene (1129 días)»); bloque de alertas vacío ocupaba demasiado → compactado; buscador desalineado (`md:py-1`); botones de mes y `summary` de Detalle < 44 px (`min-w-11`).
- Menores de F5 atendidos: m1 (filtro `/^https?:\/\//` en `EditorRed` e `importar-v1`, con pruebas), m2 (barrera `ref` y prueba de doble clic en `DialogoAprobar`), m3 (tabla explícita en `siguiente-paso.test.tsx`). m4 y m5 quedan para F7.
- Desviaciones del plan e interpretaciones (**para revisar**):
  1. Archivos fuera de la lista: `api/clienteConsultas.ts`, `ui/useMovil.ts`, `paginas/frasesBitacora.ts`, `src/web/conexiones/*`, `estudio/DialogoNuevoEpisodio.tsx` y varios `tests/web/*` nuevos.
  2. `/` y `/entrar` (tras entrar) llevan ahora al Panel; cualquier ruta desconocida va a `/`.
  3. La Matriz agrupa huecos consecutivos en tramos; los huecos se ocultan con filtro de estado o texto.
  4. «Reprogramar…» solo en vista Matriz; la secuencia sigue el orden de la tabla, no el de clic. Vista previa explícita (botón); la confirmación solo vale si coincide con lo escrito.
  5. Calendario: un chip por episodio y día (una red con fecha propia genera otro chip en su día).
  6. «Comprobar» queda deshabilitado fuera de modo real (la API es global; cada tarjeta llama al mismo endpoint).
  7. El resumen se refresca cada 30 s y al terminar subidas; los anuncios de notificaciones usan toasts `aria-live`.
  8. Redirección por sesión caducada central en `pedir()` (cubre consultas y acciones); el blocker no actúa hacia `/entrar` y el borrador se vuelca al desmontar.
  9. E2E con 16 episodios y `E2E_RAIZ_CONTENIDO`; `conexiones.spec` crea un episodio más (el Panel espera `>= 16`).
  10. Timeouts de Vitest web / Testing Library aumentados (ver flakiness).
- Revisión independiente (`task_56afabd407f2` / `ctx_28d767a76f02`), coordinada por Claude Opus: **APROBADA**, 0 bloqueantes, 5 menores; `verificar` 910/910 y `e2e` 87/87 dos veces sin reintentos (máquina caliente); 9 mutaciones detectadas y restauradas (sha256 idéntico). Sesión caducada probada (condición de la desviación 9 de F5 cumplida); m1–m3 de F5 cerrados. Desviaciones 1–10 aceptadas.
- Menores de F6 (todos atendidos en F7):
  1. `src/web/panel/calendario.ts:25,57-67`: `esMes` acepta 0000–9999; `?mes=0000-01` cuelga la pestaña y `?mes=9999-12` lanza `RangeError`. Acotar el año y probar ambos extremos.
  2. Sin `errorElement`/ErrorBoundary en `rutas.tsx`: una excepción de render deja la pantalla en blanco.
  3. `DialogoReprogramar.tsx:61-62`: la comparación JSON del cuerpo no la detecta ninguna prueba; probar cambio de selección con el diálogo abierto o documentarla como defensa extra.
  4. `src/web/paginas/frasesBitacora.ts:48-58`: frases duplicadas («Se aprobó el episodio del episodio…»).
  5. `Calendario.tsx:159`: `capitalize` muestra «Enero De 2030»; capitalizar solo la primera letra.
- Pendientes para la siguiente fase:
  - Siguiente paso exacto: **Fase 7 — Endurecimiento, LAN y entrega** (incluye m4/m5 de F5 y m1–m5 de F6).

### Fase 7 — 2026-12-09 (en revisión; sin commit, HEAD sigue en `9c034f8`)

- Hecho / archivos clave (sin dependencias nuevas):
  - Entrega: script `lan` (`node src/server/main.ts --lan`), `iniciar.bat` (Node ≥ 26, `node_modules`, compila si falta `dist`, abre el navegador; `.gitattributes` fuerza CRLF en `*.bat`), `README.md` completo (requisitos con **ffmpeg en el PATH y Edge instalado solo para el E2E**, primer arranque, variables, modos y activación de `real`, LAN, convivencia y corte, redes, respaldo, solución de problemas), `docs/nube.md`.
  - E2E nuevos: `tests/e2e/{accesibilidad,responsivo,teclado,resiliencia,lan}.spec.ts`, `apoyo-e2e.ts` (axe, animaciones, aprobar por API) y `lanzador.ts` (lanza `main.ts` con raíz y base temporales; `servidor.ts` ahora lo usa). `fixtures.ts` admite `erroresEsperados` (por prueba, con expresiones regulares). `tests/apoyo/servidor.ts` acepta `PRUEBA_HOSTS_PERMITIDOS`.
  - Pruebas de integración y web nuevas: `tests/integracion/{auditoria-secretos,lan-arranque}.test.ts` (+ `tests/apoyo/centinelas.ts`), `tests/web/{error-boundary,frases-bitacora,reprogramar-seleccion}.test.ts(x)`; ampliadas `panel`, `panel-puro`, `actividad`, `estudio-acciones` y `panel.spec`.
  - Correcciones en `src/` que halló el endurecimiento: `ui/Dialogo.tsx` (devuelve el foco a quien abrió el diálogo —los diálogos se abren por estado y Radix no lo hacía— y vuelve alcanzable con teclado el cuerpo desplazable cuando desborda), `estudio/BarraAcciones.tsx` (`DropdownMenu modal={false}`: el modal dejaba contenido enfocable bajo `aria-hidden`), `ui/PantallaError.tsx` y `rutas.tsx` (ErrorBoundary en dos niveles).
- Verificación (resultados reales; doble corrida de `npm ci && npm run verificar && npm run e2e`):
  - Corrida 1 y corrida 2 idénticas: `npm ci` 0 vulnerabilidades; Biome 196 archivos sin avisos; `tsc --noEmit` sin errores; Vitest **41 archivos, 928 pruebas pasadas**, 0 fallidas, 0 omitidas (718 `node` + 210 `web`; 910 de F6 + 18); `vite build` correcto; `npm run e2e` → **133 pasadas**, 0 fallidas, 0 omitidas, 0 reintentos (escritorio 85, tablet 24, móvil 24).
  - **axe** (`wcag2a`, `wcag2aa`, `wcag21aa`): 22 pruebas en escritorio (7 pantallas × 2 temas + menú «Otras», Simulación, Aprobar, Marcar, Restablecer, cambios sin guardar, Programar/Subir con red marcada, Reprogramar con vista previa y centro de notificaciones × 2 temas) → **0 violaciones**. Hubo hallazgos reales que se corrigieron (ver arriba); además, axe medía el contraste a mitad del fundido de entrada de los diálogos, así que el ayudante espera a que terminen las animaciones finitas.
  - `npm audit --omit=dev` → **0 vulnerabilidades** (también sin `--omit=dev`).
  - Auditoría de secretos: 10 credenciales centinela + clave de acceso en el entorno de un `main.ts` real (simulador); se recorren 13 GET, sesión (mala y buena), simulación, comprobación y ~15 peticiones con errores forzados con el centinela en ruta, consulta y cuerpo → **ningún centinela** en respuestas (cuerpo y cabeceras), salida del proceso ni archivos de `data/` (base, WAL, respaldos); `vite build` con los centinelas en el entorno → ninguno en el compilado ni en su log.
  - LAN (`127.0.0.2:8793`, nunca `0.0.0.0`): 401 sin cookie en `/api/*` y `/media/*`; Host ajeno (3 variantes) 403; la UI manda a `/entrar`, clave mala no entra, buena sí (cookie `HttpOnly`, `SameSite=Strict`, sin la clave en DOM ni `localStorage`); copiar sin `navigator.clipboard`; Range con cookie 206. `lan-arranque.test.ts`: `--lan` sin clave o sin hosts permitidos sale con 1 sin escuchar.
  - Responsivo: 360, 390, 820, 1440 y 1920 px × 7 rutas sin desborde; zoom 200 % (720×450 y 640×360) y 320 px sin desborde y con 0 violaciones axe en el Estudio; texto de 600 caracteres sin espacios + 120 palabras a 360/820/1440 sin desborde.
  - Resiliencia (servidor propio en :8792 con guion `youtube=exito, tiktok=incierto`): guardado con servidor caído conserva el texto, avisa, sobrevive a recargar («Recuperar borrador») y guarda al volver; éxito parcial → `exito`/`incierto`, recarga sin repetir nada, resolución con «Marcar TikTok a mano»; dos pestañas → 409 y «Mantener lo mío».
  - Mutaciones temporales (todas detectadas y restauradas; sha256 combinado idéntico al de antes): `esMes` sin cota (**cuelga jsdom por memoria**, o sea, el defecto original se reproduce), `frase` sin la rama «el episodio», quitar el `ErrorBoundary`, barrera `ref` de `DialogoPublicar`, `cargando` del botón de `DialogoPublicar`, comparación JSON de `DialogoReprogramar`, 404 que repite la URL (auditoría), control de `Host` (integración y E2E LAN), script `lan`, `onCloseAutoFocus`, región desplazable, `modal={false}` y `first-letter:uppercase` por `capitalize`.
  - `../content-creator` y `../video-publisher` sin cambios (el primero con `git status` vacío; el segundo solo conserva su `ORQUESTACION.md` sin seguimiento, anterior a F5).
- Menores diferidos atendidos:
  - F5 m4: `DialogoPublicar` prueba por separado la barrera síncrona (`ref`, dos `click()` dentro de un `act`) y la visual (botón deshabilitado y `aria-busy` mientras envía); quitar cada una hace fallar solo su prueba. F5 m5: README.
  - F6 m1: `esMes` acota 2000–2100 (`ANIO_MINIMO/MAXIMO`); `?mes=0000-01`, `9999-12`, `1999-12` y `2101-01` caen al mes actual (prueba web) y «Mes siguiente» no pasa de 2100-12. m2: ErrorBoundary. m3: prueba con `rerender` que cambia `ids` con el diálogo abierto (en la interfaz real el diálogo es modal y la selección no puede cambiar: la comparación es defensa extra). m4: `frase` dice «Se aprobó el episodio ep03…», «Cambió el estado en YouTube del episodio…», «Se restableció la red de YouTube del episodio…». m5: `first-letter:uppercase` («Enero de 2030»).
- Desviaciones del plan e interpretaciones (**para revisar**):
  1. Los specs nuevos corren solo en el proyecto `escritorio`; el responsivo cambia el viewport desde la prueba (los proyectos tablet/móvil siguen ejecutando solo `visual.spec.ts`). El zoom al 200 % se reproduce con la mitad de píxeles CSS (no hay API de zoom de navegador).
  2. `resiliencia` y `lan` lanzan sus propios servidores (puertos 8792 y 8793) con `lanzador.ts`; no comparten datos con el servidor de 8791. «Servidor caído» se simula cortando el `PUT` con `page.route` (el vigilante admite ese `ERR_CONNECTION_REFUSED` y, en LAN, los 401 previos a entrar, solo en esas pruebas).
  3. En la prueba de LAN el navegador trata `127.0.0.0/8` como contexto seguro: «copiar en contexto no seguro» se reproduce quitando `navigator.clipboard` con un script de inicio.
  4. `DropdownMenu` del Estudio pasa a no modal y los diálogos recuerdan/devuelven el foco: cambios de comportamiento, no del plan, para cumplir axe y «el foco regresa al cerrar».
  5. Auditoría de secretos como prueba de Vitest (`node`), no de Playwright; el compilado se genera aparte con `vite build --outDir` temporal para no depender de `dist/`. La petición `/api/alertas/descartar` guarda tal cual la clave recibida; por eso la auditoría no manda un centinela como clave de alerta (es dato del usuario, no un secreto).
  6. `iniciar.bat` abre el navegador tras 3 s fijos (no espera a `/api/salud`); no se ejecutó (solo se revisó su lógica).
- Problemas abiertos:
  - Antes de entrar en LAN, las consultas iniciales reciben 401 y el navegador los anota en consola (se toleran solo en la prueba de LAN); si molesta, la interfaz podría consultar `/api/sesion` antes que el resto.
  - Sigue en manos del usuario el cierre manual: primera importación real, primera publicación real (1 episodio, 1 red) y decisión de corte.
- Revisión independiente (`task_5a92a891b0ca` / `ctx_87e36f37eaa6`), coordinada por Claude Opus: **APROBADA**, 0 bloqueantes, 6 menores; corrida propia `verificar` 928/928, `e2e` 133/133 sin reintentos, `npm audit --omit=dev` 0; 7 mutaciones (clave LAN, `ocultar`, Host, foco del diálogo, menú no modal, ErrorBoundary, frases) detectadas y restauradas. Menores diferidos de F5 y F6 cerrados. Desviaciones 1–6 aceptadas. Problemas abiertos (401 previos a entrar en LAN, `iniciar.bat` sin ejecución completa, specs solo en escritorio, LAN con 127.0.0.2): ninguno bloquea.
- Menores de F7 (pulido posterior al commit):
  1. `src/web/ui/Dialogo.tsx:~85`: un diálogo abierto desde «Más acciones» deja el foco en `BODY` al cerrar; volver al disparador del menú y probarlo en `teclado.spec`.
  2. `tests/e2e/resiliencia.spec.ts:~43/89`: la recarga no ocurre durante la subida; usar un guion lento y recargar con el trabajo en curso.
  3. `resiliencia.spec.ts:~24` y `lan.spec.ts:~46`: tolerancias de errores de consola demasiado amplias; acotarlas a su prueba.
  4. `responsivo.spec.ts`: el «zoom 200 %» es viewport a la mitad y solo mide `documentElement.scrollWidth`; documentarlo o medir desbordes internos.
  5. `auditoria-secretos.test.ts`: corre con simulador; anotar la limitación.
  6. `tests/e2e/apoyo-e2e.ts:~21-22`: comentario huérfano.
- Pulido de F7 (sin commit; HEAD `5d62890`):
  1. m1: `Dialogo.tsx` devuelve el foco al disparador del menú cuando quien abrió el diálogo ya no sirve (desconectado o dentro de `[role="menu"]`; el contenedor del menú sigue en el DOM pero sin foco, por eso la primera versión del arreglo —solo `isConnected`— fallaba). Prueba nueva en `teclado.spec` (Más acciones → Enter → «Marcar YouTube a mano» → Escape → foco en «Más acciones»), estable en 6 repeticiones. Mutación: volver a la condición solo `isConnected` → la prueba falla; restaurada (sha256 idéntico).
  2. m2: `resiliencia.spec` — el guion añade `instagram: "colgado"`; nueva prueba «recarga durante la subida»: se publica en Instagram desde ep02, el trabajo queda `en_curso`, se recarga, el marco sigue mostrando «Subidas en curso» y, tras 2 s, hay 1 solo trabajo `en_curso` y 1 solo `POST /publicar`. Va al final del archivo porque la subida colgada ocupa el trabajador en serie hasta apagar el servidor.
  3. m3: la tolerancia de `ERR_CONNECTION_REFUSED` queda en un `describe` anidado con la única prueba que corta el `PUT`; en `lan.spec` los 401 se toleran solo en el `describe` «en el navegador» y cada prueba exige, con un vigilante de respuestas registrado tras entrar, que no haya ningún 401 posterior (la de entrar navega además a Actividad).
  4. m4: `responsivo.spec` mide desbordes internos (elementos visibles que se salen de la ventana o cuyo `scrollWidth` supera su caja sin `overflow` propio ni elipsis, ignorando `sr-only`, `aria-hidden` y zonas con scroll) además del de la página, y documenta la limitación del «zoom 200 %» (mitad de píxeles CSS, no zoom real). Mutación: un `div` de 160 px con `whitespace-nowrap` en Actividad → fallan 8 de 12 (todas las anchuras y zooms); restaurada.
  5. m5: limitaciones anotadas en `auditoria-secretos.test.ts` (modo `simulador`, errores de plataformas reales cubiertos por `publicadores`/`publicar`; Vite solo expone `VITE_*`, así que el compilado demuestra que ninguna credencial entra al bundle, no que no pudiera).
  6. m6: comentario huérfano de `apoyo-e2e.ts` movido a `violacionesAxe`.
  - Verificación: Biome 196 archivos sin avisos; `tsc` sin errores; Vitest 41 archivos, **928 pruebas** pasadas (718 `node` + 210 `web`), 0 omitidas; `npm run e2e` → **135 pasadas** (escritorio 87, tablet 24, móvil 24), 0 omitidas, 0 reintentos (133 antes: +1 teclado, +1 resiliencia). Una corrida previa falló en la prueba nueva de m1 (el diagnóstico de arriba); tras el arreglo, verde.
- Pendientes: revisión ligera y commit del pulido de F7, y el cierre manual del usuario (punto 5 de «Pendientes para retomar»). En el primer arranque con `iniciar.bat`, si el puerto está ocupado, el navegador abre otra app tras 3 s.

## Plan maestro vigente

`C:\Users\demo\AppData\Roaming\orca\agy-sessions\ef8e3c94b722bfb3a6462f4be6e7ced5\brain\4914f3bd-6170-4c74-8980-27528f2ae414\scratch\plan-opus.md` (leer §0–§9 y la fase que toque en §10).

## Pendientes para retomar

1. ~~Terminar F5~~ (hecho, en revisión; antes: completar `src/web/ui/*` restante, `src/web/estudio/*`, `src/web/api/*`, `src/web/rutas.tsx`, `src/web/main.tsx`, `tests/web/*.test.tsx`, `tests/apoyo/raiz-real.ts`, `tests/e2e/{servidor,fixtures,estudio,visual}.spec.ts`; pasar `npm ci && npm run verificar && npm run e2e`; inspeccionar con Read las capturas de `test-results/visual/` (3 tamaños × 2 temas); dejar F5 «en revisión»).
2. ~~Revisión independiente de F5 y commit local~~ (hecho: aprobada; desde 2026-12-09 coordina Claude Opus vía Orca).
3. ~~F6~~ (hecha y aprobada; antes: Panel, Actividad y Conexiones: Panel (`/`), KPIs, alertas accionables, Matriz y Calendario mensual en CDMX, filtros en URL, reprogramación masiva, Centro de notificaciones, Actividad (bitácora v1+v2), Conexiones/sincronización v1/descubrimiento, `/entrar`, pruebas `tests/web/` y `tests/e2e/{panel,actividad,conexiones}.spec.ts` + inspección visual → revisión independiente → commit local).
4. ~~F7~~ (hecha y aprobada; menores m1–m6 en pulido; antes: axe 0 violaciones (claro/oscuro y diálogos), teclado, responsivo (360–1920 px y zoom 200 %), resiliencia, LAN, auditoría de secretos centinela, `npm audit --omit=dev`, `iniciar.bat`, script `lan`, `docs/nube.md`, `README.md`, doble corrida verde de `npm ci && npm run verificar && npm run e2e` → revisión independiente → commit local).
5. ~~Cierre manual del usuario: primera importación real sobre `../content-creator` (`npm run importar` → revisar → `--aplicar`), primera publicación real de 1 episodio y 1 red con `VP_PUBLICACION=real`, y decisión de corte (`npm run corte`).~~ (trasladado a `PLAN.md` en «Hazlo tú», para ejecutar cuando terminen todos los cambios del proyecto).

**Estado final:** archivo cerrado (2026-12-14). F1–F7 y el pulido de F7 tienen commit local (`b2735a2`, revisión ligera del coordinador Opus). El cierre manual del usuario quedó pospuesto en `PLAN.md`.
