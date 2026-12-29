# PLAN — Repositorio público y GitHub Pages (rama `github-pages`)

Preparar el repo para subirlo público a GitHub y publicar solo `pages/` con GitHub Actions (portada + política de privacidad para OAuth de YouTube en Producción). Sin `git push` ni merge a `main` sin OK del usuario.

| # | Archivo | Cambio | Criterio de éxito | Ejecutor | Estado |
|---|---|---|---|---|---|
| G1 | `.gitignore`, archivos en `tests/` | Añadir `*.sqlite*`, `*.key`, `*.pem`, `*.bak`, `playwright-report/`, `test-results/` a `.gitignore`; cambiar rutas de usuario local en tests por ruta genérica | `npm run verificar` en verde; 0 coincidencias de usuario local | haiku | [x] |
| G2 | `pages/index.html`, `pages/privacidad.html`, `pages/.nojekyll` | Sitio estático mínimo en español: portada de la app y política de privacidad válida para Google OAuth (uso local/personal, APIs usadas, sin servidor propio ni cesión de datos) | HTML válido, responsive, sin secretos ni datos personales | sonnet | [x] |
| G3 | `.github/workflows/pages.yml` | Workflow de GitHub Actions que despliega solo `pages/` a GitHub Pages en `push` a `main` y `workflow_dispatch` | YAML válido; `docs/` queda fuera del artefacto | haiku | [x] |
| G4 | `` `README.md`, `ORQUESTACION.md`, `PLAN.md` `` | Limpiar notas internas/rutas locales en `README.md` si aplica y actualizar `PLAN.md` | `npm run lint` en verde; sin rutas locales | haiku | [x] |
| G5 | — | Revisión independiente (`revisor`) del diff completo, privacidad/secretos, `npm run verificar` y `npm run e2e` | Dictamen `APROBADO`; `verificar` y `e2e` en verde sin omitidas | sonnet | [x] |
| G6 | git local | Commit local tras G5; borrar rama `portadas-out` e integrar `github-pages` en `main` tras OK del usuario | `main` limpio, sin push automático | orquestador | [x] |

Siguiente paso: Plan 1 integrado en main (62628a0); ejecutar «Hazlo tú» en tu PC para publicar el repo público y activar GitHub Pages (después, decidir Plan 2 de acceso remoto).

## Hazlo tú (tras integrar `github-pages` en `main`)

1. `gh auth status`
2. Configurar tu correo `noreply` de GitHub (`https://github.com/settings/emails`) en este repo: `git config user.email "<id>+<usuario>@users.noreply.github.com"`
3. Respaldar el historial local y crear 1 commit inicial limpio en rama huérfana (comprobando antes que no haya `.env` ni `data/`). **No uses `git push --all` ni `git push --mirror`**: subirían también `historial-local`.
   - `git checkout main`
   - `git branch historial-local main`
   - `git checkout --orphan main-publico`
   - `git add -A`
   - `git status --short` *(verificar que no aparezcan `.env` ni `data/`)*
   - `git commit -m "chore: versión inicial pública de video-publisher-v2"`
4. Crear el repo público vacío en GitHub y subir solo el commit limpio como `main`:
   - `gh repo create video-publisher-v2 --public --source=. --remote=origin`
   - `git push -u origin main-publico:main`
   - *(Opcional para seguir usando este historial limpio en `main` conservando `historial-local` solo en tu PC: `git checkout -B main main-publico; git branch -d main-publico; git branch -u origin/main main`)*
5. En GitHub: **Settings → Pages → Source → GitHub Actions** y ejecutar el workflow si no corrió al subir `main`.
6. En **Google Auth Platform → Desarrollo de la marca**, configurar `https://<tu-usuario>.github.io/video-publisher-v2/` y `https://<tu-usuario>.github.io/video-publisher-v2/privacidad.html`, añadir `<tu-usuario>.github.io` en **Dominios autorizados**, pulsar **Publicar app** en **Público** y generar el nuevo `YOUTUBE_REFRESH_TOKEN`.

---

# PLAN (pendiente para después) — Acceso remoto seguro al centro

Estado: **propuesta pendiente** (no ejecutar hasta cerrar `github-pages` y elegir vía). GitHub Pages solo sirve archivos estáticos públicos y no aloja login ni backend; las dos vías seguras con PC encendida son: **Opción 1 (sin código, recomendada):** Tailscale (VPN privada con 2FA/Passkey, sin URL pública); **Opción 2 (web HTTPS sin VPN, rama futura `acceso-remoto`):** Cloudflare Tunnel + Cloudflare Access (dominio propio) + verificación criptográfica de JWT (`Cf-Access-Jwt-Assertion`) en Fastify.

| # | Archivo | Cambio | Criterio de éxito | Ejecutor | Estado |
|---|---|---|---|---|---|
| R1 | `docs/nube.md`, `src/server/{app,config,main}.ts` | Auditar `docs/nube.md` y configuración actual de red/host/CORS (solo lectura) | Informe de brechas y compatibilidad con modo local/LAN | `haiku` | [ ] |
| R2 | `src/server/http/auth-access.ts`, `src/server/config.ts`, `tests/unit/` | Middleware que valida RS256 (JWKS de Cloudflare Access), `aud`, `exp` y correo permitido (`VP_ACCESS_EMAIL`) cuando `VP_ACCESO_REMOTO=cloudflare` | Tests: sin token → 401; firma/aud/correo inválidos → 403; válido → 200 | `sonnet` | [ ] |
| R3 | `src/server/app.ts`, `src/server/http/` | Modo remoto: solo `127.0.0.1`, proteger `/api/*` y `/medios/*`, cabeceras (`CSP`, `X-Frame-Options`, `Referrer-Policy`), CORS estricto y rate-limit | Pruebas de integración en verde; ningún endpoint privado accesible sin JWT | `sonnet` | [ ] |
| R4 | `src/web/` | Manejar 401/403 (sesión expirada → aviso y recarga para reautenticar en Access) sin guardar tokens en `localStorage` | Pruebas web en verde | `haiku` | [ ] |
| R5 | `.env.example`, `README.md`, `PLAN.md` | Documentar variables remotas sin secretos | `npm run verificar` en verde | `haiku` | [ ] |
| R6 | — | Revisión independiente (`revisor`) de seguridad del diff, `npm run verificar` y `npm run e2e` | Dictamen `APROBADO`; `verificar` y `e2e` en verde sin omitidas | `sonnet` | [ ] |
| R7 | git local | Commit local en `acceso-remoto` e integración a `main` tras OK del usuario | `main` limpio, sin push automático | `orquestador` | [ ] |

Siguiente paso: pendiente de elegir entre Tailscale (sin código) o Cloudflare Tunnel + Access (R1–R7) después de cerrar github-pages.

---

# PLAN — Portadas desde `out/` y refresco de caché (pendiente de rama `portadas-out`)

Asegurar que Estudio y la bandeja «Por revisar» prioricen siempre las portadas de `out/0NN-slug/`, avisen si hay versión nueva en `out/` y refresquen la imagen al instante al reemplazar solo la portada.

| # | Archivo | Cambio | Criterio de éxito | Ejecutor | Estado |
|---|---|---|---|---|---|
| P1 | `src/server/dominio/vista.ts`, `src/server/casos/{entrantes,lista}.ts`, `src/server/http/rutas-resumen.ts`, `src/web/api/tipos.ts`, pruebas | Exponer `portadaSha256`, distinguir/priorizar `out/` frente a `projects/` en descubrimiento, detectar portada más reciente en `out/` para episodios no publicados e incluir hash de portada en cambios de `entrantes` devueltos | `npm run verificar` en verde | sonnet | [x] |
| P2 | `src/web/estudio/{VistaPrevia,DialogoAprobar,SelectorMedios}.tsx`, `src/web/revision/TarjetaEntrante.tsx`, pruebas web/E2E | Usar `?v=<portadaSha256>`, mostrar ruta (`out/` vs `projects/`) en `SelectorMedios` y aviso con botón de 1 clic «Usar versión de `out/`» en episodios no publicados | `npm run verificar` y `npm run e2e` en verde | sonnet | [x] |
| P3 | `PLAN.md`, docs | Revisión independiente, cierre y commit local | Dictamen sin pendientes graves | revisor | [x] |

Siguiente paso: `portadas-out` (`f575a43`) revisada e integrada en `main`; definir la siguiente tanda de cambios o completar «Hazlo tú».

---

# PLAN — Eliminar episodio y recargar desde lista (rama `eliminar-episodio`)

Eliminar del Estudio episodios que no estén en ninguna plataforma ni tengan trabajos abiertos, para que `lista.ts` vuelva a admitir la carpeta regenerada de `out/`.

| # | Archivo | Cambio | Criterio de éxito | Ejecutor | Estado |
|---|---|---|---|---|---|
| B1 | `estados.ts`, `esquemas.ts`, `almacen.ts`, `sqlite.ts`, `casos/episodios.ts`, `rutas-episodios.ts`, `frasesBitacora.ts`, pruebas | `POST /api/episodios/:id/eliminar` con respaldo, limpieza de `entrantes` y evento `eliminacion` | `npm run verificar` en verde | ejecutor | [x] |
| B2 | `src/web/…`, `tests/web/…`, `tests/e2e/…` | UI `DialogoEliminar` y pruebas web/E2E | `npm run verificar` y `npm run e2e` en verde | ejecutor | [x] |
| B3 | `PLAN.md`, docs | Revisión independiente, cierre y commit local | Dictamen sin pendientes graves | revisor | [x] |

Siguiente paso: `eliminar-episodio` (`2adb016`) revisada e integrada en `main`; definir la siguiente tanda de cambios o ejecutar «Hazlo tú».

---
# PLAN — Métricas de posts externos (rama `metricas-externas`)

Vincular posts de Instagram y TikTok publicados fuera de la app (Zernio `external-posts`) a episodios `publicado`/`programado` sin `idRemoto`, para que entren en Analytics. Sin push ni merge sin OK del usuario.

| # | Archivo | Cambio | Criterio de éxito | Ejecutor | Estado |
|---|---|---|---|---|---|
| E1 | `src/compartido/externos.ts`, `esquemas.ts`, `frasesBitacora.ts`, `tests/unit/externos.test.ts` | Reglas puras: `claveDeUrl`, `sugerirPost`, `vincularExterno`, esquemas y evento `vinculacion-externa` | Pruebas unitarias en verde | ejecutor | [x] |
| E2 | `src/server/puertos/externos.ts`, `publicadores/zernio-externos.ts`, `publicadores/indice.ts`, `tests/apoyo/plataformas.ts`, `tests/unit/zernio-externos.test.ts` | Cliente Zernio (`external-posts` y `syncs`) y simulador en memoria | Pruebas contra plataforma falsa, sin fugar clave ni `accountId` | ejecutor | [x] |
| E3 | `src/server/casos/externos.ts`, `http/rutas-metricas.ts`, `app.ts`, `main.ts`, `tests/integracion/externos.test.ts` | `GET /api/metricas/externos`, `POST …/sincronizar` y `POST …/vincular` | `npm run verificar` en verde | ejecutor | [x] |
| E4 | `src/web/…`, `tests/e2e/…` | UI de vinculación en Analytics y E2E | `npm run verificar` y `npm run e2e` en verde | ejecutor | [x] |
| E5 | `PLAN.md`, docs | Revisión independiente, cierre y commit local | Dictamen sin pendientes graves | revisor | [x] |
| E6 | `casos/metricas.ts`, `casos/externos.ts`, `zernio-externos.ts`, `VincularExternos.tsx`, `consultas.ts`, `esquemas.ts`, pruebas | Optimización anti-429 al vincular externos + pulido H3/H4 | `npm run verificar` y `npm run e2e` en verde | ejecutor | [x] |

Siguiente paso: `metricas-externas` (`628f074`) revisada e integrada en `main`; definir la siguiente tanda de cambios o ejecutar «Hazlo tú».

---
# PLAN — Cierre final y pendientes (rama `main`)

Orquestador: Gemini (Antigravity). Fecha: 2026-12-14.
`ORQUESTACION.md` quedó cerrado (F1–F7 completadas); el cierre manual con datos reales queda pospuesto para el final, cuando terminen todos los cambios del proyecto.

| # | Archivo | Cambio | Criterio de éxito | Ejecutor | Estado |
|---|---|---|---|---|---|
| C1 | `ORQUESTACION.md`, `PLAN.md` | Cerrar `ORQUESTACION.md` y trasladar el cierre manual al final de `PLAN.md` | `ORQUESTACION.md` cerrado, «Hazlo tú» completo en `PLAN.md` y `npm run lint` en verde | haiku | [x] |
| M1 | merge `union-fabrica`, `PLAN.md` | Integrar `union-fabrica` (`a59c147`: Zernio, Analytics, alertas, comentarios y embudo) en `main` y resolver `PLAN.md` | Sin conflictos; `npm run verificar` y `npm run e2e` en verde | sonnet | [x] |
| A1 | `src/server/casos/metricas.ts`, `src/server/http/rutas-metricas.ts`, `src/web/analytics/PaginaAnalytics.tsx` (+ app, main, cliente, pruebas) | Botón «Actualizar métricas» en Analytics y `POST /api/metricas/actualizar`: relectura forzada (salta intervalo y bloqueo `sin_permiso`), con candado compartido con el barrido automático | `npm run verificar` y `npm run e2e` en verde | ejecutor | [x] |
| A2 | `src/compartido/estados.ts`, `src/web/estudio/DialogoMarcar.tsx`, `src/server/publicadores/youtube.ts`, `src/server/casos/sondeo-remoto.ts`, `src/server/puertos/publicador.ts` (+ pruebas) | URL opcional al marcar `publicado` (prellena y conserva la guardada) y sondeo automático de YouTube «Por confirmar» con `videos.list?part=status` | `npm run verificar` y `npm run e2e` en verde | ejecutor | [x] |

Siguiente paso: A1 (`bd31a9d`) y A2 quedan listos tras revisión independiente y commit local en `main`; después, definir nuevos cambios o ejecutar «Hazlo tú».

## Hazlo tú (al terminar todos los cambios del proyecto)

Trasladado desde `ORQUESTACION.md` (punto 5 — cierre manual; requiere la PC del usuario y credenciales reales, nunca ejecutar desde un worker):

1. [x] Primera importación real sobre `../content-creator` (revisar vista previa antes de aplicar): completado tras el corte y publicación real validada.
   - `npm run importar`
   - `npm run importar -- --aplicar`
2. [x] Primera publicación real de prueba (1 episodio en 1 red, definiendo `VP_PUBLICACION=real` manualmente): completado tras el corte y publicación real validada.
3. [x] Decisión de corte desde v1: completado tras el corte y publicación real validada.
   - `npm run corte`

---
# PLAN — Unión `main` + fábrica de shorts (rama `union-fabrica`)

Unión sin commitear de `hpenapp/main` (fábrica de shorts) sobre `main` (bandeja «Por revisar», episodios desde `out/`). Sin push.

| # | Archivo | Cambio | Criterio de éxito | Ejecutor | Estado |
|---|---|---|---|---|---|
| U1 | conflictos de texto, `almacen/migraciones.ts` | Resolver conflictos; migraciones v2 métricas, v3 avisos+comentarios, v4 `entrantes` (idempotentes; una base v2 de `main` se recupera) | Sin marcadores; pruebas de migración desde v1 y desde «v2 con entrantes» | sonnet | [x] |
| U2 | `casos/escaner.ts`, README | El escáner solo LEE: alimenta embudo y alerta; la bandeja es el único camino a episodio | Prueba: el escaneo no crea episodios; entrantes cuentan como «Por revisar» | sonnet | [x] |
| U3 | — | `npm run verificar` y `npm run e2e` en verde (incluye revision.spec y analytics.spec) | Ambos en verde, sin pruebas omitidas | sonnet | [x] |

# PLAN — Bandeja «Por revisar» (rama `bandeja-revision`)

Los episodios confirmados en content-creator entran a una bandeja; el usuario los acepta (pasan a borrador con fecha, al calendario) o los devuelve con una nota. Un worker implementa → revisión independiente (`verificar` + `e2e`) → commit local. Sin push ni merge sin OK del usuario. La app nunca escribe en `../content-creator`.

| # | Archivo | Cambio | Criterio de éxito | Ejecutor | Estado |
|---|---|---|---|---|---|
| B1 | almacén (`src/server/...`) | Tabla `entrantes` y puerto (por_revisar, devuelto, aceptado; nota; hash del video) | Prueba de integración: crear, devolver, aceptar | sonnet | [x] |
| B2 | `src/server/casos/lista.ts` | Los confirmados nuevos entran a `entrantes` y no crean episodio; los devueltos no reaparecen mientras el hash no cambie | Pruebas: sin episodio, respeta devueltos, nueva versión | sonnet | [x] |
| B3 | `src/server/casos/` | Casos `aceptar` (borrador con fecha elegida) y `devolver` (nota obligatoria), con bitácora | Aceptar crea un solo episodio; no se acepta dos veces | sonnet | [x] |
| B4 | `src/server/http/` | API `/api/entrantes`, aceptar, devolver | Pruebas de API (409, 404) | sonnet | [x] |
| B5 | `src/web/` | Pestaña «Por revisar» con contador, video/portada, Aceptar/Devolver, lote, diálogo de fecha | Pruebas web y e2e del flujo | sonnet | [x] |
| B6 | `src/web/`, CLI `lista` | Botón «Copiar correcciones para content-creator»; CLI informa de la bandeja | Texto solo con devueltos y su nota | haiku | [x] |
| B7 | README | Revisión independiente y documentación | `verificar` y `e2e` en verde; sin tocar `data/` ni otros repos | revisor | [x] |

# PLAN — Mejoras de UI/UX (rama `mejoras-uiux`)

Cada fase: implementa un worker → revisión independiente (`verificar` + `e2e`) → commit local. Sin push ni merge sin OK del usuario.

| # | Archivo | Cambio | Criterio de éxito | Ejecutor | Estado |
|---|---|---|---|---|---|
| U1 | `src/web/`, `docs/revision-uiux.md` | Pasada con `ui-ux-pro-max` | Revisor aprueba | sonnet | [x] |
| U2 | `src/web/` | Skills de emilkowalski/skills (animación, detalles, saltos de layout, móvil, estrés; sin Expo, Swift ni Sonner) | Revisor aprueba | sonnet | [x] |
| U3 | `src/web/` | pbakaus/impeccable, solo `critique`, `audit`, `harden`, `clarify`; sin instalar nada ni ejecutar sus scripts | Revisor aprueba; sin repetir lo ya resuelto en U1–U2 | sonnet | [x] |
| U4 | `src/web/`, `docs/revision-pfd.md` | Cierre con perception-first-design, con puntuaciones recalculadas | Revisor aprueba | sonnet | [x] |

# PLAN — Migrar el flujo de agentes a global (completado)

Orquestador: Claude Opus (modo Opus: no edita). `local` no instalado → ejecutor Haiku; verificación Sonnet. Tarea anterior (flujo a nivel de proyecto): completada 2026-12-09.
`~` = `%USERPROFILE%`. Fase A crea lo global sin tocar el proyecto; fase B (borrar/recortar en el proyecto) espera el OK del usuario.

| # | Archivo | Cambio | Criterio de éxito | Ejecutor | Estado |
|---|---|---|---|---|---|
| G1 | `~/.claude/{agents,commands}/`, `~/.claude/CLAUDE.md` | Copiar 4 subagentes y 2 comandos; añadir bloque global a CLAUDE.md (con `.bak`) | Archivos existen; CLAUDE.md ≤ 30 líneas y conserva las 7 originales | haiku | [x] |
| G2 | `~/.config/opencode/AGENTS.md` | Reglas generales (cuota, privacidad, PLAN.md, escalamiento) | Existe, ≤ 30 líneas, sin datos de proyecto | haiku | [x] |
| G3 | `~/.config/opencode/{opencode.json,agent/editor-local.md}` | Copiar configuración de OpenCode | JSON válido; agente existe | haiku | [x] |
| G4+G6 | `~/.claude/reglas/orquestador.md`, `~/.gemini/GEMINI.md` | Regla de orquestador + agentes especializados | Ambos existen con la sección «Agentes especializados» | haiku | [x] |
| G5 | `~/.claude/plantillas/{PLAN.md,PROMPTS.md}` | Plantillas para proyectos nuevos | Ambos existen | haiku | [x] |
| B | Proyecto | Borrar duplicados y recortar AGENTS.md/CLAUDE.md | Requiere OK del usuario | haiku | [x] |
| G7 | — | Verificación: sin duplicados ni secretos, globales cortos | Informe del revisor | sonnet | [x] |

## Bloqueos (migración del flujo)

- Ejecutor `local` no instalado: se usa Haiku.
- G7 (revisor): 3 menores corregidos (redacción de Opus, «si no hay local, lo sensible espera», editor-local lee ambos AGENTS.md).
- `.agent/rules/orquestador.md` borrado: el usuario confirmó que Antigravity lee `~/.gemini/GEMINI.md`.
- `~/.claude/commands/ejecutar-plan.md.bak` (ajeno) borrado con OK del usuario.
- NO VERIFICADO: import `@~/` en `~/.claude/CLAUDE.md`; que Antigravity lea `~/.gemini/GEMINI.md`; carpeta `agent/` vs `agents/` y campos de OpenCode; modelo `qwen3.5:9b`.

# PLAN — Fábrica de shorts: publicación programada, analytics y alertas

Estado: **propuesta, pendiente de aprobación** (2026-12-09). Rama `hpenapp/main`. Workers vía Orca (Sonnet), revisión independiente.
La publicación sigue apagada; pruebas con datos sintéticos y APIs simuladas.

## Decisión sobre Instagram y TikTok (propuesta)

- **Zernio** (plan gratis: 2 cuentas, API, programación, analytics; sube archivo local y publica con la PC apagada). Los videos y el acceso a ambas cuentas pasan por un tercero.
- Respaldo sin terceros: Instagram con la API oficial disparada por la app a la hora fijada (PC encendida); TikTok en modo buzón (actual).
- NO VERIFICADO: que el plan gratis siga igual al registrarse; límites propios de TikTok sobre posts por API.

| # | Archivo | Cambio | Criterio de éxito | Ejecutor | Estado |
|---|---|---|---|---|---|
| 1 | `src/server/publicadores/zernio.ts`, `indice.ts`, `puertos/entorno.ts`, `config.ts` | Adaptador Zernio (presign, subida, `scheduledFor`) para IG y TikTok, elegible por variable | Pruebas con API falsa: programa, falla e incierto sin duplicar | sonnet | [x] |
| 2 | `casos/`, `dominio/{elegibilidad,vista}.ts` | Instagram/TikTok «programables»; consultar estado remoto hasta publicado | Un programado pasa a publicado o error en pruebas | sonnet | [x] |
| 3 | `web/conexiones`, `web/estudio`, `casos/conexiones.ts`, `README.md` | UI y textos del modo Zernio | Pruebas web en verde | sonnet | [x] |
| 4 | `almacen/migraciones.ts`, `casos/metricas.ts`, `publicadores/*-metricas.ts` | Recoger métricas (YouTube, Facebook oficial; IG/TikTok vía Zernio) | Historial por episodio y red guardado en SQLite | sonnet | [x] |
| 5 | `web/analytics/`, `rutas.tsx`, `ui/Marco.tsx` | Pantalla Analytics | Totales, tendencia y por episodio; e2e en verde | sonnet | [x] |
| 6 | `dominio/resumen.ts`, `casos/alertas.ts` | Alertas: fallo de publicación, hueco en calendario, token vencido, video listo sin programar; aviso fuera de la app | Cada regla con prueba; aviso se envía una sola vez | sonnet | [x] |
| 7 | `casos/importar-v1.ts`, `web/panel` | Entrada de la fábrica: detectar videos nuevos de content-creator y ver el embudo (importado → aprobado → programado → publicado) | Video nuevo aparece sin comando manual; solo lectura | sonnet | [x] |
| 6b | `casos/comentarios.ts`, `web/comentarios/` | Bandeja de comentarios: leer y responder (TikTok requiere conexión Business) | Pruebas con API falsa; responder pide confirmación | sonnet | [x] |
| 6c | `casos/metricas.ts`, `web/analytics/` | Mejores horas por red y sugerencia al programar | Avisa si hay pocos datos | sonnet | [x] |
| 8 | — | `npm run verificar`, `npm run e2e`, revisión | Todo en verde, sin pruebas omitidas | revisor | [x] |

Orden: 1 → 2 → 3; después 4 → 5; 6 y 7 en paralelo al final.

## Hazlo tú

- Crear cuenta en zernio.com, conectar Instagram y TikTok, y definir la clave como variable de Windows (nunca en archivos ni en el chat).

## Bloqueos

- Alcance confirmado (2026-12-09): publicar y medir en la app (comentarios, analytics, mejores horas, notificaciones); sin generar videos.
- Zernio: aceptable en principio; el usuario decide tras leer `docs/zernio-decision.pdf`.
- VERIFICADO 2026-12-12: cuenta gratis sin tarjeta sube (`POST /media/uploads`, PUT, `complete`), programa (`POST /posts`), consulta y borra (`DELETE`). API v2, `https://api.zernio.com/v2`, cabecera `Idempotency-Key` en escrituras. La clave va en `.env` (`ZERNIO_API_KEY`), cargada con `--env-file-if-exists`.
- Hallazgos para el paso 1: TikTok Business solo publica en público o `draft: true` (no `privacyLevel` privado); campos `platformOptions` Instagram `shareToFeed`, `isAiGenerated`; TikTok `videoMadeWithAi`, `commercialContentType`; clips muy pequeños se rechazan (`too_small`); estado por red en `GET /posts/{id}`.
- Pendiente: probar publicación real en público (requiere tu OK, publica de verdad); sondeo de estado en vez de webhooks.
- Hecho 2026-12-12 (pasos 1–3, sin commit): `publicadores/zernio.ts` (adaptador), `casos/sondeo-remoto.ts` (sondeo de `GET /posts/{id}`), `restablecer` borra el post remoto, tarjeta «Zernio» en Conexiones, Estudio con fecha y estado remoto. Pruebas con API falsa; **nunca probado contra la API real de Zernio**.
- Notificaciones: app local sin URL pública → consultar periódicamente; aviso de Windows.
- Hecho 2026-12-12 (pasos 4, 5 y 6c, sin commit): migración 2 (`metricas`, `metricas_estado`), `casos/metricas.ts` (recolector, panel, mejores horas), `publicadores/{zernio,youtube,facebook}-metricas.ts`, `GET /api/metricas` y `/api/metricas/mejores-horas`, pantalla `/analytics` y sugerencia en el Estudio. VERIFICADO con una lectura `GET /metrics/posts` real (200, forma `data/pagination/meta`; el plan gratis incluye analytics). **Sin verificar contra la API real**: forma de las filas con datos, `groupBy=dayOfWeek,hour`, `videos.list` de YouTube con el permiso actual y los campos de Facebook (`views`, `likes.summary`, `comments.summary`); un 401/403 quedará como «sin permiso» en la pantalla.
- Hecho 2026-12-14 (pasos 6, 6b y 7, sin commit): migración 3 (avisos enviados, comentarios, vistos del embudo), `casos/{alertas,comentarios,escaner,versiones-video}.ts`, `avisos/windows.ts` (opt-in `VP_AVISOS_WINDOWS=1`), `publicadores/zernio-comentarios.ts`, `/api/comentarios`, `/api/embudo`, pantalla `/comentarios` y embudo en el Panel. En móvil las alertas y el embudo van plegados/al final para no enterrar los episodios. **Sin verificar**: toast real de Windows, rutas de comentarios de Zernio contra la API real, responder en público real. `verificar` 1130 pruebas verdes; `e2e` 149 verdes. Falta el paso 8 (revisión).
- 2026-12-14: pasos 1–8 hechos y revisados; verificar 1133 pruebas y e2e 149 en verde. Falta: prueba real con tu OK (publicar y responder en público), permisos de YouTube/Facebook (docs/plan-permisos-apis.pdf).
