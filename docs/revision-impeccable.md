# Revisión con Impeccable (`critique`, `audit`, `harden`, `clarify`)

Fecha: 2026-12-09 · Fuente: <https://github.com/pbakaus/impeccable> v4.13.1, usada solo como guía. No se instaló ni se ejecutaron sus scripts, hooks o detector, y no se crearon `PRODUCT.md`, `DESIGN.md` ni `.impeccable/`. Complementa a `revision-pfd.md`, `revision-uiux.md` y `revision-emil.md`; no revierte ninguna de sus decisiones.

Referencias: `SKILL.md`, `critique`, `critique-rubric`, `audit`, `harden`, `clarify` y `craft-floor` (la exige `SKILL.md` antes de editar). No se usaron comandos de estilo.

## Método

⚠️ DEGRADED: single-context (encargo delegado, sin subagentes; detector no ejecutado por instrucción). Evidencia: capturas de `tests/e2e/visual.spec.ts` (1440, 820 y 390 px, claro y oscuro; se abrió una muestra) y el código de `src/web/`. Las notas son juicio del evaluador, no medición.

Modo de la interfaz según la guía: «Operate» (herramienta de trabajo).

## `critique`: heurísticas de Nielsen (0–4)

| # | Heurística | Antes | Después | Motivo |
|---|---|---|---|---|
| 1 | Estado del sistema | 3 | 4 | Un servidor caído no se notaba (F1). |
| 2 | Lenguaje del usuario | 3 | 3 | Actores internos y plurales rotos corregidos; queda F10. |
| 3 | Control y libertad | 3 | 3 | Sin deshacer al descartar alertas (ya anotado). |
| 4 | Consistencia | 3 | 3 | Hora en 24 h y 12 h (F10). |
| 5 | Prevención de errores | 3 | 3 | Confirmaciones y casillas ya cubiertas. |
| 6 | Reconocer antes que recordar | 3 | 3 | Ids completos y fecha del borrador; quedan nombres de archivo largos en listas. |
| 7 | Flexibilidad y eficiencia | 2 | 2 | Solo Ctrl+S (F11). |
| 8 | Minimalismo | 3 | 3 | Panel con muchos datos por tarjeta (PFD M4). |
| 9 | Recuperación de errores | 2 | 3 | Un refresco fallido borraba la pantalla (F2); avisos antiguos ocultos (F3). |
| 10 | Ayuda | 3 | 3 | Ayuda contextual suficiente. |
| | **Total** | **28/40** | **30/40** | Bueno |

- **Especificidad:** pasa. Aprobación firmada, simulación y estados por red son propios de este producto.
- **Carga cognitiva:** 2 fallos de 8 (elecciones y agrupación en las tarjetas del Panel): moderada.
- **Fortalezas:** una sola acción principal en el Estudio; casillas en lo irreversible; estados con icono, texto y color.
- **Personas:** Alex (experto) echa de menos atajos; Sam (teclado y lector) bien cubierto; Casey (móvil) no podía leer ids cortados ni saber que había errores fuera de vista.

## `audit`: salud técnica (0–4)

| Dimensión | Antes | Después | Hallazgo principal |
|---|---|---|---|
| Accesibilidad | 3 | 3 | Enlace de alertas bajo 24 px (corregido); sin probar con lector de pantalla. |
| Rendimiento | 3 | 3 | Un paquete de 213 kB gzip; sin problemas observados en local. |
| Temas | 4 | 4 | Tokens y modo oscuro completos. |
| Responsive | 3 | 4 | Ids cortados sin forma de leerlos en táctil. |
| Integridad | 3 | 4 | Franja de color lateral en avisos y alertas (patrón vetado por la guía). |
| **Total** | **16/20** | **18/20** | Excelente |

## Hallazgos y estado

| ID | P | Hallazgo | Cambio | Estado |
|---|---|---|---|---|
| F1 | P1 | Con datos en pantalla, un servidor caído no se notaba. | Banda «Sin conexión con el servidor» con «Reintentar» en todas las secciones; se quita sola al volver. | Aplicado. En reposo tarda ~30 s en detectarse (intervalo del sondeo, más 3 s de reintentos); con subidas activas, unos segundos. |
| F2 | P1 | Un refresco fallido sustituía el Panel (cerrando diálogos y selección), la bitácora (también al fallar «Cargar más»), las redes, el descubrimiento y la vista previa de v1 por solo el error. | Se conservan los datos y se avisa con «Reintentar». Sin datos, la pantalla de error de siempre. | Aplicado |
| F3 | P2 | Con la pila de avisos desbordada, los errores antiguos quedaban fuera de vista sin indicio; el salto al más nuevo no tenía prueba (observación del revisor). | Botón «Ver avisos anteriores» y prueba en navegador. | Aplicado |
| F4 | P2 | Ids cortados con puntos suspensivos, legibles solo con `title` (observación del revisor). | Pasan a varias líneas en el Estudio y la lista. | Aplicado |
| F5 | P3 | La prueba de la pila de avisos no podía fallar (observación del revisor). | Usa 4 errores y 4 confirmaciones, y exige que la pila desborde. | Aplicado |
| F6 | P2 | Bitácora: «Por local», «Por lan», «Por trabajador». | «esta computadora», «la red local», «la cola de subidas». | Aplicado |
| F7 | P3 | Confirmación de sincronizar: «1 eventos», «1 conflictos». | Frases con la cifra aparte, válidas con cualquier número. | Aplicado |
| F8 | P3 | El borrador recuperable no decía de cuándo era. | Muestra fecha y hora. | Aplicado |
| F9 | P3 | Franja lateral en avisos en línea y alertas; enlace «Ver las N en el Panel» muy bajo. | Borde completo teñido; enlace de 44 px en móvil y 24 px en escritorio. | Aplicado |

### Ronda del revisor

| Observación | Cambio | Estado |
|---|---|---|
| Con la red del dispositivo cortada, TanStack pausaba las consultas y la banda no salía. | `networkMode: "always"` (el servidor es local) y refresco al volver la red. | Aplicado |
| Borrador recuperable: «12:00 p.m).». | No se recorta el punto de «p.m.». | Aplicado |
| «Ver avisos anteriores» dejaba el foco en `body`. | El foco pasa al aviso más antiguo. | Aplicado |
| Un refresco fallido borraba la vista previa de v1. | Se conserva, con «Reintentar». | Aplicado |
| La detección en reposo no es inmediata. | Anotado en F1. | Aplicado |

## Pendientes y descartadas

| ID | P | Hallazgo | Estado | Motivo |
|---|---|---|---|---|
| F10 | P3 | Matriz y calendario usan «15:00»; el resto, «3:00 p.m.». | Pendiente | El formato corto cabe en las celdas; unificar es decisión de gusto. |
| F11 | P3 | Sin atajos más allá de Ctrl+S. | Pendiente | Es una función nueva, no un arreglo. |
| F12 | P3 | Las peticiones no tienen tiempo límite: un servidor colgado deja el indicador girando. | Pendiente | Cortar una subida o sincronización podría informar un fallo que no ocurrió. |
| — | | Panel: una línea por red en móvil; deshacer «Descartar»; virtualizar listas; teléfono físico y lector de pantalla. | Pendiente | Ya anotados en revisiones anteriores. |
| — | | Pruebas de RTL, CJK e idiomas más largos (`harden`). | Descartada | Interfaz en español para una sola persona. |
| — | | Service worker, modo sin conexión, esqueletos nuevos. | Descartada | App local; la carga ya está cubierta. |

Sin dependencias nuevas. La publicación no cambia.

## Comprobación

- Pruebas: `tests/web/impeccable.test.tsx` y `tests/e2e/emil.spec.ts`.
- Capturas revisadas en escritorio y móvil, claro y oscuro, incluidas las de servidor caído y pila de avisos llena (script temporal, no queda en el repo).
