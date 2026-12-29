# Revisión de diseño PFD (Mode 1, evaluación)

Fecha: 2026-12-09 · La evaluación (puntuaciones y evidencias) describe la app **antes** de las correcciones. El estado actual de cada hallazgo está en la tabla siguiente.

## Contexto (paso 0)

- **Audiencia:** una sola persona, experta, que prepara y publica episodios infantiles en cuatro redes desde su PC o el móvil por LAN.
- **Intención:** saber qué falta, aprobar y publicar sin errores irreversibles (duplicados, texto no revisado, fecha equivocada).
- **Tipo:** herramienta interna de trabajo. No aplican prueba social, urgencia ni embudos; en L3 se evalúa coherencia entre lo que dice la interfaz y lo que pasa, y en L4 la arquitectura de decisión.
- **Lo que ya funciona:** un solo botón principal contextual en el Estudio; confirmaciones con casilla en lo destructivo; foco inicial en «Cancelar»; estados con icono + texto + color; tokens coherentes en claro y oscuro; navegación inferior en móvil; objetivos táctiles de 44 px y sin desborde horizontal (verificado por `visual.spec.ts`).
- **Sistema de diseño:** Tailwind v4 con tokens propios + Radix + lucide + Inter (confianza 95).

## Estado de los hallazgos

A1–A3, M1 y M2 se corrigieron en el commit `747fdd5`; el resto, en la segunda ronda (sin commit). Ninguno requirió decisión de producto, cambios en la publicación ni dependencias nuevas.

| # | Estado | Qué se hizo o qué queda |
|---|---|---|
| A1 | Corregido | El simulador ya no afirma «Credenciales presentes». |
| A2 | Corregido | Textos completos y miniatura de portada en Aprobar. |
| A3 | Corregido | Casilla en el pie fijo del diálogo. |
| M1 | Corregido | Banda móvil de una línea desplegable y tema en menú. |
| M2 | Corregido | Los diálogos dicen que es simulado; en modo desactivada usan el condicional. |
| M3 | Corregido | Leyenda en Calendario y Estudio, color junto a cada cifra del Panel, iconos de 14 px. |
| M4 | Corregido en parte | Sin ceros, Aprobados y Borradores separados, Alertas vacías ocultas en móvil. **Pendiente:** las tarjetas siguen en dos columnas, no en una línea por red. |
| M5 | Corregido | El tramo lleva año si cruza de año o no es el actual. |
| M6 | Corregido | En simulador, «Sin configurar» en neutro; instrucciones y «Corte definitivo» plegados; «Comprobar» oculto fuera de modo real, explicado una vez. |
| M7 | Corregido | Sin estado preseleccionado. |
| M8 | Corregido | `/entrar` sin navegación ni campana. |
| B1 | Corregido | Sin doble punto. |
| B2 | Corregido | El id no se parte (`whitespace-nowrap`), comprobado en navegador a 360 px con los ids de prueba. El aviso no pasó a fila propia. |
| B3 | Corregido | Sin cuerpo vacío ni línea doble. |
| B4 | Corregido | Los eventos de v1 conocidos usan la frase de v2; los desconocidos siguen como «Evento «x» de v1». |
| B5 | Corregido | «Detalle» de ancho completo con chevron. Las tarjetas conservan su alto. |
| B6 | Corregido en parte | Video móvil de 50vh a 40vh. **Pendiente:** «Aprobar» sigue visible antes que los textos (la barra de acciones es fija). |
| B7 | Corregido | Se quitó la insignia de la cabecera; quedan la pestaña de red y el pie. |
| B8 | Corregido | «Simular» aparece deshabilitado con su motivo. |

Las puntuaciones PFD no se han recalculado. Sin comprobar: móvil físico, lector de pantalla y los modos real y desactivada en navegador (solo en pruebas web).

## Puntuación

| Capa | Nota | Estado | Motivo principal |
|---|---|---|---|
| L0 Carga cognitiva | **68** | falla | Cabecera permanente, tarjetas redundantes, Conexiones muy densa |
| L1 Primera impresión | **74** | pasa | Limpia y creíble; en móvil lo útil queda bajo el pliegue |
| L2 Fluidez de procesamiento | **78** | pasa | Sistema visual consistente; fallan detalles de texto y símbolos sin leyenda |
| L3 Sesgos y coherencia | **55** | falla | La interfaz afirma cosas que no comprobó (credenciales, texto «revisado») |
| L4 Arquitectura de decisión | **64** | falla | La decisión más cara (aprobar) se toma con información recortada |
| **Global** | **68** | | (L0×1,5 + L1+L2+L3+L4) / 5,5 |

No se aplican topes de dependencia: ninguna capa baja de 40 ni hay violaciones críticas. A1 y A2 son graves, pero la banda de «Modo simulador» y la aprobación firmada en el servidor las atenúan.

## Hallazgos

«Captura» = observado en pantalla; «código» = inferido de `src/`. Las rutas de código son relativas a `src/`.

### Alta

**A1. «Credenciales presentes» cuando faltan todas** · Estudio → Simulación y Programar/Subir · L3
- Evidencia: captura de ambos diálogos (✓ «Credenciales presentes») frente a Conexiones (las 4 redes en «Falta»). Código: `server/publicadores/indice.ts:85` pasa `() => []` en modo simulador y `server/publicadores/comun.ts:135` lo convierte en esa frase.
- Por qué: una marca verde fluida se cree sin examinar (Reber & Schwarz 1999). Al pasar a modo real, la persona confía en una comprobación que nunca existió.
- Arreglo: en simulador, mostrar el estado real como aviso no bloqueante («Simulador: faltan 3 variables») o «Credenciales: no se comprueban en simulador», con icono neutro.

**A2. «Revisé el video y los textos» sobre textos recortados y sin video** · diálogo Aprobar · L3/L4
- Evidencia: captura: YouTube, Instagram y Facebook terminan en «…» (los hashtags quedan ocultos); no hay video ni miniatura de portada, solo nombres de archivo. Código: `web/estudio/DialogoAprobar.tsx:97` (`line-clamp-3`).
- Por qué: la aprobación firma contenido que el propio diálogo no deja ver; la casilla se vuelve un trámite (el valor por omisión y el camino fácil deciden, Thaler & Sunstein 2008).
- Arreglo: quitar `line-clamp-3` (el cuerpo ya se desplaza) o añadir «Ver completo» por red, y mostrar la miniatura de la portada junto a «Video/Portada».

**A3. La casilla que habilita «Aprobar» queda fuera de vista en móvil** · diálogo Aprobar · L4
- Evidencia: captura móvil: botón deshabilitado y ninguna casilla ni explicación visible (cuerpo 576 px de 682 px).
- Por qué: sin señal del siguiente paso, el rastro se corta (Pirolli & Card 1999).
- Arreglo: llevar la casilla al pie fijo del diálogo, encima de los botones (nueva prop `pie` en `ui/Dialogo.tsx`).

### Media

**M1. La cabecera ocupa ~170 px (20 %) en móvil, en todas las pantallas** · global · L0/L1
- Evidencia: capturas móviles: banda de 4–5 líneas + título de la app + fila de campana y 3 botones de tema. Código: `web/ui/Marco.tsx:60` y `:111`.
- Por qué: un aviso permanente deja de leerse y sigue ocupando memoria de trabajo (Cowan 2010; Sweller 1988), justo el que importa: «las subidas son de mentira».
- Arreglo: en móvil, una sola línea (chip «Simulador · v1» desplegable), campana junto al título y el tema dentro de un menú o de Conexiones.

**M2. El modo simulador desaparece dentro de los diálogos** · Programar/Subir · L3
- Evidencia: captura móvil: la banda queda tapada y el diálogo dice «Subir a YouTube y TikTok» y «Se programa en la plataforma…», sin indicar que es simulado.
- Arreglo: aviso dentro del diálogo y etiqueta «Simular subida a…» cuando el modo es simulador.

**M3. Los símbolos de estado no tienen leyenda** · Calendario, lista del Estudio, barras del Panel · L2/L0
- Evidencia: capturas: iconos de 11–12 px sin texto (`web/panel/Calendario.tsx:39`, `web/estudio/ListaEpisodios.tsx:71-72`); barras morado/azul/gris sin clave (`web/panel/Kpis.tsx:13`, nombres solo en `aria-label`); icono naranja de «sin publicación» en días vacíos (`Calendario.tsx:105`).
- Por qué: obliga a recordar cinco o seis códigos (Cowan 2010).
- Arreglo: leyenda compacta única con los mismos iconos y colores sobre el calendario y bajo las tarjetas; icono ≥ 14 px.

**M4. Las tarjetas del Panel empujan el trabajo abajo y mezclan conceptos** · Panel · L0/L1
- Evidencia: captura móvil: las 4 tarjetas y Alertas llenan la primera pantalla y media; ningún episodio visible. Cada tarjeta tiene 6 datos, incluido «Problemas: 0»; «Pendientes: 8» suma aprobados y borradores aunque la barra los separa (`Kpis.tsx:75`).
- Por qué: 24 datos compiten antes de la tarea (Hick 1952; Cowan 2010).
- Arreglo: ocultar los ceros, separar «Aprobados / Borradores», en móvil tarjetas de una línea por red; colapsar «Alertas» cuando no hay ninguna.

**M5. Hueco de calendario sin año** · Panel, matriz · L2/L3
- Evidencia: captura: «mié 9 dic – jue 10 ene (1129 días)»; parece un mes. Código: `web/panel/Matriz.tsx:13-17`. (Las fechas de 2030 son sintéticas, pero el caso ocurre con cualquier cruce de año.)
- Arreglo: añadir el año cuando el tramo cruza de año o no es el actual.

**M6. Conexiones muestra todo desplegado y en rojo** · Conexiones · L0/L2
- Evidencia: captura: 4 etiquetas «Falta» + 13 cruces rojas en un modo que no necesita credenciales; instrucciones y límites siempre abiertos (`web/conexiones/TarjetaRed.tsx:77-87`); cuatro «Comprobar» deshabilitados; al final, comandos de terminal del corte definitivo (`web/paginas/Conexiones.tsx:18-20`).
- Por qué: alarma sin acción posible y carga extraña (Sweller 1988); el rojo pierde valor de señal (Green & Swets 1966).
- Arreglo: en simulador usar tono neutro («Sin configurar»); plegar «Cómo conectarla» y «Corte definitivo»; ocultar «Comprobar» fuera de modo real y decirlo una vez.

**M7. «Marcar a mano» confirma con un valor preseleccionado** · Estudio · L4
- Evidencia: captura: «Programado» marcado y «Marcar» activo; `web/estudio/DialogoMarcar.tsx:21`. Los demás diálogos con consecuencias piden una acción explícita.
- Por qué: el valor por omisión se acepta sin pensar (Thaler & Sunstein 2008) y cambia el registro que evita duplicados.
- Arreglo: sin preselección; botón «Marcar como programado/publicado».

**M8. Entrar muestra la navegación completa y la campana sin sesión** · Entrar · L4/L0
- Evidencia: captura: menú de 4 secciones, campana y tema alrededor del formulario (`web/rutas.tsx:29`, hijo de `Marco`).
- Por qué: cinco salidas que no llevan a nada compiten con la única acción (Hick 1952; Green & Swets 1966).
- Arreglo: sacar `/entrar` de `Marco`; añadir el nombre de la app sobre el formulario.

### Baja

| # | Pantalla | Evidencia | Capa | Arreglo |
|---|---|---|---|---|
| B1 | Simulación / Publicar | «3:00 p.m..» con doble punto (captura; `web/estudio/DialogoSimulacion.tsx:65`) | L2 | Quitar el punto final |
| B2 | Reprogramar, móvil | «Pierde la aprob/ación» y «ep09-animal/-9» partidos (captura; `web/panel/DialogoReprogramar.tsx:251`) | L2 | `break-words` en vez de `break-all`; el aviso, en su propia fila |
| B3 | Salida sin guardar | Franja vacía con dos bordes entre texto y botones (captura; `web/ui/Dialogo.tsx:115`) | L2 | No pintar el cuerpo sin `children` |
| B4 | Actividad | «Evento «creacion» de v1»: clave interna sin acento (captura; `web/paginas/frasesBitacora.ts:52`) | L2/L3 | Frases para eventos de v1 |
| B5 | Actividad | Dos eventos en tarjetas altas, «Detalle» en gris pequeño que no parece pulsable (captura) | L4 | Icono de despliegue y fila entera pulsable |
| B6 | Estudio, móvil | El video llena la primera pantalla; «Aprobar» aparece antes que cualquier texto (captura) | L1/L4 | Limitar el video a ~45 % del alto en móvil |
| B7 | Estudio, escritorio | El estado se repite en cabecera, bajo la pestaña de red y en el pie (captura) | L0 | Dejar cabecera (episodio) y pestaña (red) |
| B8 | Menú «Otras» | En un borrador solo ofrece copiar; «Simular» no aparece ni dice por qué (captura; `web/estudio/PaginaEstudio.tsx:117`) | L4 | Mostrarlo deshabilitado con motivo («Aprueba primero») |

## Las 3 correcciones de mayor impacto

1. **Diálogo Aprobar honesto (A2 + A3):** textos completos, miniatura de portada y casilla en el pie fijo. Estimado: L3 +10, L4 +10.
2. **Estado veraz en simulador (A1 + M2, y de paso M6):** no decir «Credenciales presentes», marcar los diálogos como simulación y bajar el rojo de Conexiones. Estimado: L3 +12, L0 +3.
3. **Cabecera y Panel compactos en móvil (M1 + M4):** banda en una línea, tema en menú, tarjetas sin ceros. Estimado: L0 +8, L1 +6.

Las mejoras estimadas son juicio del evaluador, no medición.

## Cobertura y límites

**Visto en capturas:** Panel (matriz, calendario, selección), Estudio (edición, solo lectura, cambios sin guardar, error de longitud, menú «Otras»), Actividad, Conexiones, Entrar (vacío y clave errónea), centro de notificaciones y diálogos Aprobar, Programar/Subir, Simulación, Marcar, Restablecer, Salida sin guardar, Reprogramar y Nuevo episodio. Escritorio 1440 px y móvil 390 px, claro y oscuro (se abrió una muestra de las combinaciones, no todas); tableta solo el Estudio.

**No revisado:**
- Diálogos de conflicto (409), cambio de versión de video y confirmación de sincronización.
- Subida en curso, fallo o resultado incierto, alertas con contenido, avisos emergentes y pantallas de error (con datos sintéticos no se provocaron).
- Modo real o desactivado, lista de episodios desplegada en móvil, vista «Portada».
- Teclado, lector de pantalla, contraste medido y animación (hay specs de axe y teclado; no se ejecutaron aquí).
- Los 50 ms de primera impresión: no se midieron con personas.

**Sobre las pruebas:** `npx playwright test tests/e2e/visual.spec.ts` pasó (72/72), pero sus capturas `entrar-*` muestran el esqueleto del Panel: sin clave, `/entrar` redirige a `/`. Las de Entrar de este informe se hicieron con un servidor con clave. Los diálogos se capturaron con un script temporal fuera del repo y el mismo servidor de pruebas.

**Sobre el método:** se cargaron la rúbrica, las restricciones, la referencia psicológica, los antipatrones y el esquema; del índice de aprendizajes, las reglas heurísticas y los 5 ejemplos ancla solo los encabezados, condiciones y puntuaciones. No se cargó el perfil de Tailwind. Se omitieron los pasos 8 y 9 y no se ejecutó ningún script de PFD.

*Hallazgos iniciales: se puede profundizar en una capa, ampliar citas o pasar a derivar soluciones.*

## Segunda pasada (cierre)

Fecha: 2026-12-09 · Rama `mejoras-uiux`. Sustituye a «Las puntuaciones PFD no se han recalculado» y a la parte de «No revisado» que aquí se indica.

**Revisado con capturas nuevas** (datos sintéticos, 1440 y 390 px, tema claro): además de lo de la primera pasada, diálogos de conflicto, versión y sincronización; subida en curso, éxito, fallo, incierto y omitida; alertas y notificaciones con contenido; avisos emergentes; pantalla de error, sin conexión, episodio y ruta inexistentes; lista móvil desplegada y vista «Portada». Se cargaron las heurísticas, los ejemplos ancla y el perfil Tailwind. Se omitieron los pasos 8 y 9; no se ejecutaron scripts de PFD.

### Puntuación

| Capa | Antes | Ahora | Qué impide subir más |
|---|---|---|---|
| L0 Carga cognitiva | 68 | **76** | En móvil, las 4 tarjetas y las alertas ocupan la primera pantalla; el Estudio sigue denso |
| L1 Primera impresión | 74 | **78** | En móvil, ni episodios (Panel) ni textos (Estudio) se ven sin desplazar |
| L2 Fluidez de procesamiento | 78 | **84** | «15:00» y «3:00 p.m.» conviven; ids partidos por el guion en Actividad |
| L3 Sesgos y coherencia | 55 | **80** | Algunos mensajes dan por hecho un solo caso («esa red» con dos bloqueadas) |
| L4 Arquitectura de decisión | 64 | **80** | «Descartar» no se deshace; en el conflicto no está claro qué opción conviene |
| **Global** | **68** | **79** | (L0×1,5 + L1+L2+L3+L4) / 5,5 |

Todas las capas pasan y no se aplican topes. Son juicio del evaluador sobre capturas, no medición.

### Hallazgos nuevos

| # | Pantalla | Evidencia | Capa | Estado |
|---|---|---|---|---|
| S1 | Alertas | «3:00 p.m..» con doble punto en el detalle | L2 | Corregido |
| S2 | Programar / Subir | El botón anunciaba Facebook aunque la comprobación ya lo había descartado | L3/L4 | Corregido: solo cambia la etiqueta; la petición es la misma |
| S3 | Estudio, subiendo | Aconsejaba restablecer la red en plena subida | L3 | Corregido: pide esperar |
| S4 | Estudio, incierto | Afirmaba «ya están en la plataforma» sin saberlo | L3 | Corregido: «pueden estar ya» |
| S5 | Cabecera móvil, subiendo | Tres filas (~140 px) | L0/L1 | Corregido: una fila, icono y porcentaje |
| S6 | Calendario móvil | Un bloque por cada día vacío | L0 | Corregido: los días seguidos se agrupan |
| S7 | Actividad | «Terminó una subida» aun si falló o quedó incierta; simulaciones indistinguibles; frase estrujada en móvil | L2/L3 | Corregido |

Además, se estabilizó la prueba «tras volver a entrar» de `sesion-caducada.test.tsx`.

### Pendiente (decisión tuya o fuera de alcance)

| Tema | Por qué no se aplicó |
|---|---|
| M4: una línea por red en el Panel móvil | Rediseño de la tarjeta; decide si compensa perder cifras |
| B6: textos antes que «Aprobar» en móvil | Descartado antes: la barra de acciones es fija |
| Conflicto: destacar «Mantener lo mío» o «Usar lo guardado» | Decisión de producto sobre qué versión manda |
| F10: unificar «15:00» y «3:00 p.m.» | Gusto |
| F11: más atajos de teclado | Función nueva |
| F12: tiempo límite en las peticiones | Podría informar como fallida una publicación que sí ocurrió |
| Deshacer «Descartar» una alerta | Ruta nueva en el servidor |
| Virtualizar listas; partir el paquete | Dependencia o sin beneficio hoy |
| Reservar espacio al cargar Conexiones | Salto mínimo; no se volvió a medir |
| Teléfono físico, lector de pantalla y modo real en navegador | Requieren a la persona usuaria |

**Verificación:** `npm run verificar` y `npm run e2e` en verde.
