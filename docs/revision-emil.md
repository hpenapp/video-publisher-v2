# Revisión con las skills de Emil Kowalski

Fecha: 2026-12-09 · Fuente: <https://github.com/emilkowalski/skills> (usada como guía de diseño; no se instaló ni se ejecutó nada). Complementa a `revision-pfd.md` y `revision-uiux.md`; no revierte ninguna de sus decisiones.

**Skills aplicadas:** `emil-design-eng`, `review-animations`, `find-animation-opportunities`, `improve-animations`, `remove-animations`, `animation-performance`, `fix-layout-shift`, `break-ui`, `interrupt-ui`, `mobile-native`.
**No aplican:** Expo, Swift, Sonner (excluidas); `gestures` (no hay arrastre); `prototype`, `pick-ui-library`, `learn-taste`, `ask-emil`, `animation-vocabulary`; `choreograph` y `apple-design` (sin entradas en grupo ni gestos).

## Aplicadas

| # | Skill | Hallazgo | Cambio |
|---|---|---|---|
| 1 | break-ui (observación del revisor) | Con 3+ errores solo quedaban 2 huecos para confirmaciones, que se desplazaban entre sí; la pila podía tapar el móvil. | Cuatro huecos propios para confirmaciones; la pila mide como máximo 40 % del alto en móvil (70 % en escritorio), se desplaza y muestra el aviso más nuevo. Respeta la zona segura. |
| 2 | improve-animations (curvas) | `ease-out` suave y valores sueltos. | Token `--ease-out: cubic-bezier(0.23, 1, 0.32, 1)`. |
| 3 | emil-design-eng (origen) | Menús y notificaciones aparecían sin relación con su botón. | `scale 0.97` + fundido (150 ms) desde el disparador; diálogos centrados (200 ms); avisos suben 0,5 rem. |
| 4 | interrupt-ui | Las entradas eran `@keyframes`. | Transiciones con `@starting-style`. No hay animaciones de salida: cerrar es inmediato. |
| 5 | review-animations (movimiento reducido) | La regla anulaba también los fundidos y congelaba el indicador de carga. | Quedan los fundidos y el giro (1,5 s); sin escalas ni desplazamientos. |
| 6 | emil-design-eng (pulsación) | Los botones solo se oscurecían. | `Boton` además se encoge a 0,97 (no con movimiento reducido). |
| 7 | fix-layout-shift | El botón «cargando» sin icono se ensanchaba. | El indicador va sobre el texto. |
| 8 | fix-layout-shift (medido) | La banda del modo empujaba la página al llegar la configuración. | Se reserva el alto de la visita anterior (`vp:alto-banda`; no guarda texto). En la primera visita aún se mueve. |
| 9 | fix-layout-shift (medido) | Las flechas de episodio llegaban tarde y empujaban el editor (CLS 0,086 en móvil). | Cabecera del episodio de alto fijo. |
| 10 | mobile-native | Destello gris al tocar; texto de botones seleccionable. | Solo con puntero grueso: sin destello y respuesta propia en `:active`; `user-select: none` en controles. |
| 11 | mobile-native | Color de la barra del navegador sin definir. | `theme-color` por esquema, ajustado al tema elegido. |
| 12 | mobile-native | En apaisado la muesca podía tapar contenido. | `safe-area-inset` lateral en la raíz. |
| 13 | mobile-native | El desplazamiento de diálogos y notificaciones arrastraba la página. | `overscroll-behavior: contain`. |
| 14 | break-ui | Textos largos sin espacios desbordaban avisos y diálogos; ids cortados sin forma de leerlos. | `break-words`/`min-w-0`; `title` en el id del Estudio y de la lista. |
| 15 | emil-design-eng | El chevron de la banda giraba de golpe. | Misma transición que los otros chevrones. |

CLS en segunda visita, medido en `/`, Estudio, Actividad y Conexiones a 390 y 1440 px: ≤ 0,05 (antes, hasta 0,11).

## Descartadas

| Recomendación | Motivo |
|---|---|
| Animar cambios de sección, pestañas, filtros, listas o escalonados | Uso muy frecuente: añade espera. |
| Animar acordeones (`details`) | Frecuente y requiere animar altura. |
| Salidas animadas de diálogos, menús y avisos | Cerrar debe ser inmediato; evita capas que bloquean clics. |
| Mantener pulsado para confirmar | Las casillas de confirmación (PFD A3) ya protegen y funcionan con teclado. |
| Celebraciones, muelles, difuminados | Herramienta de producción. |
| `overscroll-behavior: none` en `html` | Es un documento que se desplaza; recargar al tirar es útil. |
| `interactive-widget=resizes-content` | Subiría las dos barras fijas sobre el teclado y quedaría poco espacio para escribir. |
| `scrollbar-gutter: stable` | Radix ya compensa la barra al abrir diálogos. |
| `will-change` | Sin tirones observados; solo se animan `opacity`, `scale` y `translate`. |

## Pendientes

| Recomendación | Motivo |
|---|---|
| Probar en un teléfono real (pulsación, destello, muesca, barra del navegador) | No se puede comprobar con emulación. |
| Reservar el espacio de las secciones de Conexiones mientras cargan (CLS ≈ 0,05) | Ganancia pequeña; alto variable. |
| Fixture «peor caso» con interruptor (`break-ui`) | Revisado por código y con un error largo; no se montó el interruptor. |

No hacen falta dependencias nuevas.

## Comprobación

`tests/web/emil.test.tsx`, `tests/web/uiux.test.tsx` y `tests/e2e/emil.spec.ts`.
