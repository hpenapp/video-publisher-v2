# AGENTS.md — video-publisher-v2

Reglas generales de trabajo (cuota, privacidad, PLAN.md, escalamiento): `~/.config/opencode/AGENTS.md`. Aquí solo lo propio de este repo.

## Proyecto
App local (Node ≥ 26, TypeScript, Fastify + SQLite, React + Vite) que prepara y publica episodios de video en YouTube, Facebook, Instagram y TikTok.
Sucesora de `../video-publisher` (v1); importa la cola de `../content-creator`.

## Estructura
- `src/compartido/` reglas puras · `src/server/` API, almacén, publicadores y CLI · `src/web/` interfaz.
- `tests/{unit,integracion,web,e2e,apoyo}/`.
- `ORQUESTACION.md`: estado de fases y reglas permanentes. `PLAN.md`: tarea en curso.
- Intocables: `../content-creator` y `../video-publisher` (solo lectura), `data/` (base real), `.env*` (salvo `.env.example`), `dist/`, `node_modules/`; `package-lock.json` solo vía npm.

## Comandos
- Instalar: `npm ci`
- Todo (lint + tipos + pruebas + build): `npm run verificar`
- Por partes: `npm run lint` · `npm run tipos` · `npm test` · `npx vitest run <archivo>`
- Navegador: `npm run e2e` (requiere ffmpeg en el PATH y Edge)
- Arrancar: `npm start` o `iniciar.bat`

## Convenciones
- Comentarios, docs, UI y mensajes en español; identificadores de dominio en español sin acentos ni ñ.
- Dependencias con versión exacta; nada global.
- Sin `git commit` salvo que el usuario o el orquestador lo pidan; nunca `git push`.

## Privacidad de este repo
- Hay credenciales reales en las variables de Windows: no leas `.env*` ni imprimas el entorno.
- Nunca definas `VP_PUBLICACION=real`. Las pruebas usan datos sintéticos, nunca `../content-creator`.
