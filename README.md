# video-publisher-v2

Centro de mando local de publicación de videos cortos (YouTube, TikTok, Instagram y Facebook), listo para migrar a la nube. Edita textos por red, aprueba con huella, simula, programa/sube y vigila el estado de cada episodio. Reemplaza a `../video-publisher` (v1) sin tocar `../content-creator`.

Sitio estático en `pages/` (portada y política de privacidad para Google OAuth), publicado con GitHub Pages por `.github/workflows/pages.yml`; no es parte de la app local.

## Requisitos

| Qué | Para qué |
|---|---|
| **Node.js 26 o superior** (trae `node:sqlite`; ejecuta los `.ts` sin compilar) | Todo |
| **npm** (viene con Node) | Instalar y ejecutar |
| Windows 10/11 | Probado ahí; `iniciar.bat` es de Windows |
| **`ffmpeg` en el `PATH`** | **Solo para las pruebas E2E**: generan un video y una portada reales |
| **Microsoft Edge instalado** | **Solo para las pruebas E2E**: Playwright usa `channel: 'msedge'` y no descarga navegadores |

Para usar la aplicación (no las pruebas E2E) bastan Node y npm.

## Instalación y arranque

```
npm ci
iniciar.bat          # o: npm run build && npm start
```

`iniciar.bat` comprueba Node ≥ 26 y `node_modules`, compila la interfaz si falta `dist/` y abre http://127.0.0.1:8790. Los datos viven en `data/` (ignorada por git).

Otros comandos: `npm run verificar` (lint + tipos + pruebas + compilación), `npm run e2e` (pruebas de navegador), `npm run dev` (servidor con recarga + Vite en :5173).

## Primer arranque: importar → revisar → aplicar

La publicación nace **apagada**. Para traer la cola de v1:

1. `npm run importar` — vista previa. **No escribe nada**: lista qué se crearía, qué cambiaría y qué entra en conflicto.
2. Revisa el plan (también en la pantalla **Conexiones → Sincronizar desde v1**).
3. `npm run importar -- --aplicar` — aplica. Antes respalda la base. Es idempotente: se puede repetir.

La app nunca escribe en `../content-creator` ni en `../video-publisher`.

## La lista sale de `out/`

Después del [corte](#convivencia-con-v1-y-corte), cada episodio que marques como terminado en content-creator (`- Confirmado: sí`) entra a la bandeja **Por revisar**. **No es todavía un episodio**: no aparece en la cola ni en el calendario hasta que lo aceptes. En convivencia no entra ninguno, para no chocar con la cola de v1.

- **Al arrancar** la app.
- Con el botón **Sincronizar con out/** (Estudio y Por revisar), que también actualiza la bandeja.
- Con `npm run lista` (vista previa, **no escribe**; informa «Por revisar: N» y «Devueltos: N») y `npm run lista -- --aplicar` (respalda antes).

Si `out/` tiene un video o una portada que un episodio aún no publicado no usa, **Estudio** lo avisa y permite usarlos con un clic (si estaba aprobado, hay que aprobar de nuevo).

Para quitar un episodio que no está en ninguna red ni tiene subidas abiertas: **Estudio → Otras → Eliminar episodio…** (respalda la base antes y no borra archivos de content-creator). Con **Sincronizar con out/** puedes volver a traerlo.

Entra cada carpeta de `out/` con `- Confirmado: sí` (exactamente así) cuyo número y video (SHA-256) no estén ya en la cola, con sus textos, la portada y la última versión del video. Un episodio existente **nunca se sobrescribe**. Una carpeta mal escrita se reporta y no detiene a las demás. Sincronizar varias veces no duplica nada.

### Flujo: terminado → Por revisar → aceptar o devolver → borrador → aprobar → programar

1. **Terminado**: en content-creator dejas `- Confirmado: sí` en `publicacion.md` (significa «terminado, listo para revisión»; el formato no cambia).
2. **Por revisar** (pestaña del menú, con contador): ves el video, la portada y los textos por red de cada episodio.
3. **Aceptar**: eliges la fecha (se propone la `Salida` del archivo o el día siguiente al último, 15:00) y se crea el **borrador** con los textos de la carpeta; entra al calendario como cualquier borrador. Con las casillas puedes **aceptar varios a la vez** (cada uno con su fecha propuesta). Antes de crearlo se vuelve a comprobar que el número y el video no existan ya y que el video sea el mismo que revisaste; solo se acepta una vez.
4. **Devolver**: escribes una nota (obligatoria). El episodio pasa a **Devueltos** y no vuelve a aparecer mientras no cambie. Reaparece en «Por revisar», con tu nota anterior a la vista, cuando llega una **versión nueva del video** (`-v2`…), cuando cambian los **textos** de `publicacion.md` o la portada, o cuando se quita y se vuelve a poner «Confirmado: sí» entre dos sincronizaciones.
5. **Aprobar → programar**: igual que siempre, desde el Estudio.

Si una carpeta deja de estar confirmada (o desaparece) mientras espera en «Por revisar», sale de la bandeja sin tocar ningún episodio.

**Copiar correcciones para content-creator**: en «Devueltos», el botón copia un texto en español con cada episodio devuelto (número, carpeta y nota) y unas instrucciones breves para corregir y volver a marcar `- Confirmado: sí`. Solo lo copia al portapapeles: la app nunca escribe en content-creator.

### `publicacion.md`

```markdown
# 019 · Título — publicación
- Confirmado: sí
- Salida: 2030-01-15 15:00
- Contenido para niños: sí
- Etiqueta de IA: sí

## YouTube

**Título:** Un título

**Descripción:**

Varias líneas.

**Hashtags:** #uno #dos

## Facebook

**Texto:**

El texto.

**Hashtags:** #uno

## Instagram

**Texto:**

El texto.

**Hashtags:** #uno

## TikTok

**Texto:**

El texto.

**Hashtags:** #uno
```

- El número del encabezado debe ser el de la carpeta.
- `Salida` es opcional (hora de Ciudad de México). Sin ella se propone el día siguiente al último episodio, a las 15:00.
- La carpeta necesita además `<NNN-slug>-vN.mp4` y `portada-<NNN-slug>-1080x1920.png`.
- Si dice (fuera de los textos de las redes) que **ya se publicó o programó**, o «no volver a subir», **no entra a la bandeja** y se reporta. Si de verdad hay que subirlo, quita esa línea.

### Reenlazar episodios de `projects/`

`npm run lista` también cambia a `out/<NNN-slug>/` los episodios que apuntan a `projects/` cuando el número coincide y el video es **idéntico** (SHA-256), y la portada también (si `out/` la tiene). Conserva estados, textos, fechas, historial y aprobación. Lo que no es idéntico se reporta y no se toca. Solo funciona después del [corte](#convivencia-con-v1-y-corte), con la app sin subidas abiertas para ese episodio, y **nunca ocurre solo al arrancar**.

## Variables

Se leen del entorno de Windows y, si existe, de un archivo `.env` en la raíz (ignorado por git; copia `.env.example` y rellénalo). Lo definido en Windows manda sobre el `.env`. `.env.example` lista solo los nombres.

| Variable | Defecto | Uso |
|---|---|---|
| `CONTENT_CREATOR_ROOT` | `../content-creator` | Carpeta de contenido (cola, videos, portadas; ver [Carpeta de contenido](#carpeta-de-contenido)) |
| `VP_DATOS` | `data/` | Base SQLite, respaldos y candado |
| `VP_PUERTO` | `8790` | Puerto (v1 usa 8787) |
| `VP_HOST` | `127.0.0.1` | Otro valor exige clave y hosts permitidos |
| `VP_ACCESO_CLAVE` | — | Clave de acceso (≥ 12 caracteres). **Secreta** |
| `VP_HOSTS_PERMITIDOS` | — | `host:puerto` extra, separados por coma. Obligatoria en LAN |
| `VP_PUBLICACION` | `desactivada` | `desactivada` · `simulador` · `real` |
| `VP_SIMULADOR_GUION` | — | JSON `{"facebook":"exito\|fallo\|incierto\|colgado"}`; solo con `simulador` |
| `VP_AVISOS_WINDOWS` | `0` | `1` muestra un aviso de Windows (PowerShell 5.1, sin instalar nada) cuando aparece una alerta crítica o de atención; cada alerta se avisa una sola vez y se vuelve a avisar si se resuelve y reaparece. El texto no lleva secretos ni rutas |
| `VP_COMENTARIOS_HORAS` | `24` | Horas sin responder un comentario antes de generar la alerta |
| `VP_LISTO_DIAS` | `5` | Un video aprobado y sin programar genera alerta si sale en menos de estos días |
| `YOUTUBE_CLIENT_ID`, `YOUTUBE_CLIENT_SECRET`, `YOUTUBE_REFRESH_TOKEN` | — | YouTube |
| `META_PAGE_ID`, `META_PAGE_ACCESS_TOKEN`, `META_IG_USER_ID`, `META_GRAPH_VERSION` (opcional, `v24.0`) | — | Facebook e Instagram |
| `TIKTOK_ACCESS_TOKEN`, **o** `TIKTOK_CLIENT_KEY` + `TIKTOK_CLIENT_SECRET` + `TIKTOK_REFRESH_TOKEN` | — | TikTok (respaldo directo) |
| `ZERNIO_API_KEY` | — | Instagram y TikTok vía Zernio (ver abajo). Con ella, las variables `META_IG_USER_ID`/`META_PAGE_ACCESS_TOKEN` y las de TikTok pasan a ser opcionales |

La pantalla **Conexiones** muestra qué falta (solo nombres, nunca valores) y cómo conseguirlo.

## Carpeta de contenido

Cada episodio nuevo va en su propia subcarpeta de `out/`, en la raíz de `CONTENT_CREATOR_ROOT`:

```
out/001-leon/001-leon-v1.mp4                    # cada corrección sube la versión: -v2, -v3…
out/001-leon/portada-001-leon-1080x1920.png
out/120-trex/…
```

- La carpeta se llama `<número>-<nombre>`; el número admite cualquier cantidad de dígitos (`01-`, `10-`, `120-`) y es el número del episodio. La lista se ordena por número.
- El video se llama como su carpeta más `-v<N>.mp4`. Las carpetas sin número se ignoran.
- Al editar un episodio solo se admite un video de `out/` cuya carpeta tenga su mismo número.
- La carpeta `out` puede estar escrita con mayúsculas (`Out`).
- Si el número ya lo usa otro episodio, la app no crea el nuevo ni lo renumera: cambia el número de la carpeta.

«Nuevo episodio» y el descubrimiento ofrecen solo videos de `out/`. Las rutas ya guardadas siguen funcionando: `projects/<slug>/out/<slug>-v<N>.mp4` y `projects/publicacion/portadas/`. La cola de v1 sigue en `projects/publicacion/`. v1 no conoce `out/`: `npm run exportar` devuelve a los episodios reenlazados sus rutas de `projects/`; los que nacieron en `out/` (o cambiaron de video después) quedan fuera del `cola.json` y avisa cuáles son y qué números faltan. Esos se publican desde v2.

### Archivo `.env`

`npm start`, `npm run lan` y `npm run dev` arrancan con `node --env-file-if-exists=.env`: si existe `.env` en la raíz, se cargan sus variables (es opcional, está en `.gitignore` y no se imprime nunca). Si la misma variable está en Windows, **manda Windows**. `iniciar.bat` usa `npm start`, así que también lo carga. Un `.env` nuevo solo se lee al reiniciar.

## Zernio (Instagram y TikTok)

[Zernio](https://zernio.com) programa y publica en Instagram y TikTok con su API v2 (`https://api.zernio.com/v2`). Con `ZERNIO_API_KEY` definida, **Instagram y TikTok se programan por Zernio** y se publican solos a la hora fijada, aunque la PC esté apagada. **Sin la clave siguen los adaptadores directos** (Instagram «publicar ahora» con la API de Meta; TikTok al buzón): es el respaldo y no hace falta cambiar nada. YouTube y Facebook no cambian.

1. Crea una cuenta en zernio.com y conecta Instagram y TikTok (TikTok Business).
2. Genera una clave de API y ponla en `.env` como `ZERNIO_API_KEY=...` (o como variable de Windows). Nunca la pegues en el chat, en `PLAN.md` ni en el código.
3. Reinicia la app. En **Conexiones**, la tarjeta «Zernio» muestra si la clave está (solo el nombre de la variable) y, en modo `real` con **Comprobar**, qué cuentas hay conectadas y cuál falta.
4. En el Estudio, Instagram y TikTok se programan como las demás redes, con su propia fecha opcional. La publicación queda `programado`; cada pocos minutos la app consulta `GET /posts/{id}` (no hay webhooks: la app es local) y la pasa a `publicado` (con enlace) o `error`. Lo que falta más de 3 horas se consulta cada 30 min; lo cercano o vencido, cada 5 y 1 min.
5. Para cambiar la fecha de un programado: **Restablecer** la red (borra el post en Zernio con `DELETE /posts/{id}`; si Zernio no responde, no se restablece), edita la fecha, aprueba y programa de nuevo.

**Publicaciones de Instagram y TikTok hechas fuera de la app:** en **Analytics → Vincular externos** se leen de Zernio (solo con `VP_PUBLICACION=real` y `ZERNIO_API_KEY`), se sugiere a qué episodio pertenece cada una (por enlace, fecha o texto) y, con un clic en **Vincular**, quedan enlazadas al episodio y se miden como las demás. «Sincronizar con Zernio» pide a Zernio que relea las cuentas. Solo se vinculan episodios ya programados o publicados que aún no tienen publicación en esa red.

Límites de Zernio: 60 peticiones por minuto (el sondeo se limita a 40) y 25 posts por hora y cuenta; los videos muy pequeños se rechazan (`too_small`); TikTok Business solo publica en público; error 402 = problema de plan o facturación. Si tras enviar el post la conexión se corta o Zernio responde 5xx, queda **incierto** y nunca se reintenta solo: revisa Zernio y márcalo o restablécelo (la `Idempotency-Key` de cada episodio y red evita duplicados al repetir). **Los videos y el acceso a esas cuentas pasan por un tercero.** Los adaptadores de Zernio se probaron solo contra una API falsa, no contra la real. Si quitas `ZERNIO_API_KEY` con posts ya programados en Zernio, quedan sin sondeo hasta que la vuelvas a poner.

## Alertas y aviso de Windows

El Panel y la campana muestran las alertas del resumen: publicación fallida o incierta, un post de Zernio que falló o desapareció, huecos en el calendario (primer día vacío por red), credencial faltante, vencida o que pide reconectarse (YouTube, Meta, Zernio; en modo `real` se comprueba como mucho una vez por hora, y solo en las redes que ya salieron de borrador), «sin permiso» al leer métricas, aprobados sin programar a menos de `VP_LISTO_DIAS`, caída fuerte de vistas (la última publicación con 3 días o más contra el promedio de las 5–10 anteriores; solo con ≥ 5 previas y promedio ≥ 100 vistas) y comentarios sin responder más de `VP_COMENTARIOS_HORAS`.

Con `VP_AVISOS_WINDOWS=1`, las **críticas y de atención** se avisan además con un aviso de Windows (PowerShell 5.1, sin instalar nada; si falla el toast, un globo de `NotifyIcon`). Cada alerta se avisa **una sola vez** (tabla `avisos_enviados`) y se vuelve a avisar si se resuelve y reaparece; si llegan más de 3 a la vez, se resumen en un solo aviso. El texto va sin secretos ni rutas y viaja por la entrada estándar (nunca en la línea de comandos). El aviso se marca antes de enviarlo: si falla, no se insiste. **No se verificó con un toast real** en esta PC.

## Comentarios

La pantalla **Comentarios** lista los comentarios de terceros de Instagram y TikTok por episodio y red (filtro «Sin responder» o «Todos»), con el contador de no leídos en la navegación. Solo con `VP_PUBLICACION=real` y `ZERNIO_API_KEY`: cada 10 minutos como mínimo se lee `GET /inbox/comments/{postId}` de lo publicado en los últimos 30 días (máx. 30 peticiones por minuto; Zernio puede retrasar la lista hasta 10 min). En TikTok la gestión de comentarios exige la conexión «TikTok for Business»; sin ella Zernio responde `PLATFORM_LIMITATION` y la pantalla lo explica en vez de mostrar un error.

**Responder es público**: se hace comentario por comentario, con un diálogo que muestra el destino y el texto exactos y pide confirmar; nunca es automático ni en lote. El envío lleva una `Idempotency-Key` fija por comentario y el servidor rechaza una segunda respuesta. Las respuestas públicas son gratis en Zernio; los mensajes privados (DM) cuentan para la cuota y **no están implementados**. El texto de los comentarios se muestra siempre como texto, nunca como HTML. Nunca probado contra la API real de Zernio.

## Entrada de la fábrica (escáner y embudo)

**Decisión de la unión: la bandeja «Por revisar» es el único camino por el que un video de `out/` de content-creator se vuelve episodio** (carpeta con `Confirmado: sí` en `publicacion.md`, luego Aceptar). El escáner de la fábrica **solo lee**: cada minuto (o con **Buscar ahora** en el Panel) mira `content-creator` sin escribir nada y alimenta el embudo y las alertas; **nunca crea ni cambia episodios** (no existe `VP_ESCANER`). Solo actúa en modo «convivencia» y, para lo nuevo, solo lee `out/`; las carpetas de `projects/` únicamente sirven para detectar versiones nuevas de episodios que ya existen.

- **Embudo del Panel**: Por revisar (entrantes de la bandeja, contados por episodio) → importado → aprobado → programado → publicado → medido (estas cuentan publicaciones —episodio × red— que llegaron al menos hasta ahí).
- **Avisos**: «N video(s) sin importar» (cola de v1 pendiente; se trae a mano desde Conexiones o con `npm run importar -- --aplicar`), «video(s) sin episodio» (carpetas de `out/` que aún no son entrante ni episodio) y la alerta «versión nueva del video». La alerta «video listo sin programar» sale de los episodios aprobados sin programar.
- **Base de datos**: las migraciones van en orden v2 métricas, v3 avisos y comentarios, v4 `entrantes` (todas idempotentes). Una base que ya abrió la versión de `main` (su v2 era `entrantes`) se recupera sola al abrir: recibe las tablas que le faltan, con respaldo previo en `data/respaldos/`.

## Modos de publicación

| Modo | Qué pasa |
|---|---|
| `desactivada` (defecto) | No se sube nada. La simulación (*dry-run*) sí funciona |
| `simulador` | Adaptadores falsos: las subidas son de mentira y no llegan a ninguna red |
| `real` | Sube de verdad |

En `simulador` el recolector de métricas también corre y **guarda cifras inventadas en la base** (tabla `metricas`) para lo que el simulador marque como publicado. Esas filas se mezclarían con las reales si luego cambias a `real`: usa una base aparte para probar.

### Cómo activar `real` (lo haces tú, a propósito)

1. Define en Windows las credenciales de cada red que vayas a usar (Conexiones te dice cuáles).
2. Define `VP_PUBLICACION=real` en las variables de entorno de tu cuenta y **reinicia** la aplicación.
3. En **Conexiones** pulsa **Comprobar** (lee las variables en vivo del registro de Windows).
4. **Primera vez: un solo episodio y una sola red**, y verifícalo en la plataforma antes de seguir. Los adaptadores se probaron contra plataformas falsas, nunca contra las reales.

Nada hace red solo por arrancar: un trabajo interrumpido queda `fallido` (si no había salido nada) o `incierto` (si pudo haber salido) y **nunca se reintenta solo**; tú decides.

## Red local (LAN)

```
set VP_ACCESO_CLAVE=una-clave-larga-de-al-menos-12-caracteres
set VP_HOSTS_PERMITIDOS=192.168.1.20:8790
npm run lan
```

`npm run lan` equivale a `VP_HOST=0.0.0.0`. **No arranca** sin `VP_ACCESO_CLAVE` y sin `VP_HOSTS_PERMITIDOS` (la IP de este equipo y el puerto, tal como se escribirán en el navegador del otro dispositivo). Con clave, `/api/*` y `/media/*` exigen sesión (cookie `HttpOnly`, 12 h, 5 intentos por minuto); un `Host` ajeno recibe 403.

> **La LAN va en HTTP sin cifrar.** Úsala solo en una red doméstica de confianza. La clave y la cookie viajan en claro dentro de esa red. En Internet, no.

## Convivencia con v1 y corte

Mientras v1 siga existiendo, v2 está en modo **convivencia**: antes de crear o ejecutar un trabajo relee `cola.json` de v1 y **rechaza** subir lo que v1 ya tenga `programado`, `publicado` o con error (o si no puede leerlo). Lo inverso no se puede impedir sin escribir en v1: **publica solo desde una app**.

Cuando v1 esté cerrada y todo importado: `npm run corte` (informe de requisitos) y `npm run corte -- --confirmar CORTE-DEFINITIVO`. Es opt-in y reversible: `npm run corte -- --revertir`. `npm run exportar -- --salida <carpeta>` escribe un `cola.json` en formato v1 para volver atrás a mano.

## Qué hace (y qué no) cada red

| Red | Qué hace | Límites |
|---|---|---|
| YouTube | Sube en **privado** con fecha de publicación | La portada se pone a mano en Studio |
| Facebook | Programa un reel | De 10 minutos a 29 días hacia adelante |
| Instagram | Con Zernio: **programa**. Sin Zernio: **publica ahora** | Sin Zernio **no programa por API**; programar es a mano en Meta Business Suite |
| TikTok | Con Zernio: **programa** (solo público). Sin Zernio: deja el video en el **buzón** | Sin Zernio, texto, etiqueta de IA y hora se ponen en el celular |

## Respaldo y restauración de `data/`

Es la **única copia** del estado de v2. Antes de importar, migrar o cortar, la app respalda sola en `data/respaldos/`.

- **Respaldar:** con la app **cerrada**, copia la carpeta `data/` completa (base, `-wal`/`-shm` si existen y `respaldos/`) a otro disco.
- **Restaurar:** cierra la app, borra o aparta `data/video-publisher.sqlite*` y copia ahí el respaldo (o un archivo de `data/respaldos/`), luego arranca.

## Seguridad

Sin secretos en disco ni en la interfaz; `ocultar()` censura credenciales en errores, logs y bitácora; `Host` y `Origin` validados; CSP sin scripts en línea; el cliente HTTP solo habla HTTPS con los hosts de cada plataforma y no sigue redirecciones. `npm audit --omit=dev` debe quedar sin altas ni críticas. Para pasar a la nube: [`docs/nube.md`](docs/nube.md).

## Solución de problemas

| Síntoma | Qué hacer |
|---|---|
| «Ya hay otra instancia usando estos datos» | Hay otra app abierta. Si no, borra `data/servidor.lock` y `data/servidor.lock.reemplazo` |
| «El puerto 8790 está ocupado» | Cierra el otro programa o cambia `VP_PUERTO` |
| `VP_ACCESO_CLAVE`/`VP_HOSTS_PERMITIDOS` obligatorias | Estás en LAN (`VP_HOST` no local): define ambas |
| Una red aparece «Falta» en Conexiones | Define sus variables (solo nombres visibles) y reinicia la app; no hace falta reiniciar para **Comprobar** en `real` en Windows |
| Pantalla «Algo salió mal» | Recarga; tus cambios sin guardar se recuperan con «Recuperar borrador» |
| Un trabajo quedó `incierto` | Comprueba en la plataforma y usa **Marcar … a mano** o **Restablecer** |
| `npm run e2e` falla al arrancar | Falta `ffmpeg` en el `PATH` o Microsoft Edge |
| «Cambios sin guardar» al salir | Elige guardar, descartar o seguir editando |
