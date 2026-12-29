# Revisión UI/UX (skill `ui-ux-pro-max`)

Fecha: 2026-12-09 · Base: capturas reales con datos sintéticos (`tests/e2e/visual.spec.ts`: 1440, 820 y 390 px, claro y oscuro, con diálogos y menú) y el código de `src/web/`. Complementa a `docs/revision-pfd.md`; no revierte ninguna de sus decisiones.

## Método

- Lista completa de `references/quick-reference.md` (10 categorías) y búsquedas puntuales de UX y React.
- La skill no define agentes ni roles. `ui-styling` y `design-system` no se invocaron: no se cambia de librería ni de tokens de marca.
- `references/pro-rules.md` es una lista para apps nativas; no aplica a esta web.
- La propuesta de `--design-system` (paleta verde azulado y naranja, Plus Jakarta Sans de Google Fonts) se descartó: cambia la identidad y pide un recurso externo. Su patrón (barra lateral, filtros, resumen, tabla) ya es el de la app.

## Aplicadas

| # | Prioridad | Regla de la skill | Hallazgo | Cambio | Estado |
|---|---|---|---|---|---|
| 1 | Alta | `skip-links` | No había salto al contenido. | Enlace «Saltar al contenido», visible al enfocarlo. | Aplicada |
| 2 | Alta | `focus-on-route-change` | Al cambiar de sección el foco quedaba en el menú y la pestaña siempre se llamaba igual. | Título por pantalla y episodio; foco al contenido al cambiar de sección (no entre episodios ni filtros), también tras «Guardar y salir» y «Descartar y salir». | Aplicada |
| 3 | Alta | `focus-not-obscured` | La barra de acciones y la navegación móvil podían tapar el campo enfocado. | `scroll-margin-bottom` en los controles del contenido. | Aplicada |
| 4 | Alta | `persistent-errors` | Los avisos de error desaparecían a los 6 s. | Se quedan hasta cerrarlos (hasta cuatro); las confirmaciones nuevas se ven aunque la pila esté llena. «Cerrar aviso» mide 44 px en móvil. | Aplicada |
| 5 | Alta | `confirmation-dialogs` | «Descartar mis cambios» (menú y aviso de solo lectura) y «Descartar borrador» borraban con un clic. | Los tres piden confirmación. | Aplicada |
| 6 | Media | `color-contrast` (3:1 en controles) | El borde de campos y listas casi no se veía. | Token `--control` solo para campos; tarjetas y separadores igual. | Aplicada |
| 7 | Media | `state-preservation` | El episodio abierto podía quedar fuera de la lista del Estudio. | La lista se desplaza hasta él, sin mover la página. | Aplicada |
| 8 | Media | `empty-states` | «Sin resultados» y «Sin episodios» no ofrecían salida. | Botones «Limpiar búsqueda» y «Quitar filtros». | Aplicada |
| 9 | Media | `password-toggle`, `error-placement` | En Entrar no se podía ver la clave; el error no estaba ligado al campo. | Botón «Mostrar clave», `aria-invalid`/`aria-describedby` y foco de vuelta al campo. | Aplicada |
| 10 | Media | `inline-validation`, `error-clarity` | En «Marcar», un enlace mal escrito solo dejaba el botón apagado. | Mensaje al salir del campo. | Aplicada |
| 11 | Media | `error-clarity` | Reprogramar decía «Aplicar a 0 episodios» antes de calcular nada. | «Aplicar» hasta tener vista previa. | Aplicada |
| 12 | Baja | `error-placement` | El error de fecha de «Nuevo episodio» no estaba ligado al campo. | `aria-invalid` y `aria-describedby`. | Aplicada |
| 13 | Baja | `heading-hierarchy` | Estudio sin `h1` cuando no hay episodio o falla la carga. | `h1` solo para lectores de pantalla. | Aplicada |
| 14 | Baja | `cursor-pointer`, `press-feedback`, `tap-delay` | Botones con cursor de flecha, sin respuesta al pulsar. | Cursor de mano, oscurecido al pulsar y `touch-action: manipulation`. | Aplicada |
| 15 | Baja | `keyboard-shortcuts` | Ctrl+S no se anunciaba. | `title` y `aria-keyshortcuts` en «Guardar». | Aplicada |

## Pendientes o descartadas

| Prioridad | Recomendación | Estado | Motivo |
|---|---|---|---|
| Media | Panel móvil: una línea por red (`content-priority`) | Pendiente | Ya anotado como M4 en la revisión PFD; ganancia pequeña y requiere rediseñar la tarjeta. |
| Media | Deshacer «Descartar» de una alerta (`undo-support`) | Pendiente | Necesita una ruta nueva en el servidor. |
| Baja | Virtualizar listas de más de 50 episodios | Pendiente | Hoy son pocas decenas; conviene medir antes y, para hacerlo bien, haría falta una dependencia. |
| Baja | Partir el paquete por rutas (`bundle-splitting`) | Pendiente | Se sirve en local o por LAN (212 kB gzip): sin beneficio apreciable. |
| Baja | Texto base de 16 px en móvil | Descartada | Es una herramienta densa; los campos ya usan 16 px, así que iOS no hace zoom. |
| Baja | Tabla ordenable (`sortable-table`) | Descartada | El orden cronológico es el que usa «secuencia» al reprogramar. |
| Baja | No deshabilitar el envío (`submit-not-pre-disabled`) | Descartada | Los botones apagados tras casilla o vista previa son decisiones de seguridad (PFD A2, A3, M7). |
| Baja | «Aprobar» después de los textos en móvil | Descartada | Decisión B6 de la revisión PFD: la barra de acciones es fija. |
| Baja | Nuevas paleta y tipografía, recursos de Google Fonts | Descartada | Cambia la identidad y añade recursos externos. |

## Comprobación

- Pruebas nuevas: `tests/web/uiux.test.tsx` y `tests/e2e/uiux.spec.ts`.
- `visual.spec.ts` captura ahora también menú «Otras», Marcar, Restablecer, Programar/Subir, Simulación, Salida sin guardar y Reprogramar.
- Sin comprobar: teléfono físico, lector de pantalla y los modos real y desactivada en navegador.
