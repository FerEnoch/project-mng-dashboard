# Portada reemplaza / y app se muda a /tablero
Branch: `feat/team-task-board` · Delivery: `portada-tablero`

## Specs

- S1. “La portada reemplaza a / y la app se muda a /tablero.”
- S2. “Me gusta la 03-equipos-acceso, pero con una modificación: El copy está feo. Utilizamos un tono neutro y no el imperativo. Vamos a reemplazar "Creá Operaciones de clientes, invitá por email y asigná responsables. Cada persona ve Mis tareas, el Tablero y sus Avisos" por "Crea tu tablero de tareas, invita por email y asigna responsables. Cada persona lee el tablero del proyecto, modifica sus tareas asignadas y recibe avisos personales.". También reemplazamos "Entrá al tablero" por "lanzar app".”
- S3. “"var la demo de ejemplo" se saca”
- S4. “El card de la derecha que muestra un poco la interfaz de la app, la vamos a cambiar por un video corto de la app en funcionamiento. Una muestra sin audio. Haz un video demo con playwright-cli + remotion - mostrámelo previamente para ver si lo apruebo”

## Tasks

- T1 · S2, S3, S4 · done · parent inline · actualizado design/portada-norte/03-equipos-acceso.html a tono neutro, botón Lanzar app, sin secundaria, aside solo video autoplay (2 comentarios canvas resueltos)
- T2 · S4 · done · parent inline + playwright-cli · grabación cruda WebM 1280x800 sin audio (34s + recorte 18s) cableada en el artboard; al usuario no le convence el video pero aprueba el layout e indica implementar
- T3 · S1 · in_progress · bounded writer `gentle-ai-worker` · mudar app public/index.html a public/tablero.html, portada nueva en /, dev-server, board-api teamBoardUrl, tests, README
- T4 · S1-S4 · done · parent inline · verificación: node --test tests/*.test.mjs 50/50, node --check de .mjs tocados OK, git diff --check limpio, HTTP real 200 en /, /tablero, /tablero.html, /acceso, video webm y /tablero?vista=mis-tareas
- T5 · done · dev-server corriendo en background (job-1, puerto 8788) para e2e manual del usuario
- Verificación independiente `gentle-ai-verify` (read-only): S1-S4 cumplidas; 2 mayores (mezcla de otra unidad en tablero.html:23-32 bloquea commit conjunto; teamBoardUrl sin cobertura) + 2 menores (title portada, regresión contenida OK). Correcciones aplicadas por parent: title a portada + 2 probes nuevos (teamBoardUrl y fidelidad landing) → suite 52/52, diff-check limpio. Resta: partir el diff al commitear (sin commit autorizado) y video final a gusto del usuario.
- S5. “al tocar "Lanzar App" no va al acceso sino al tablero. Hacé un repaso del flow completo para que tenga sentido.” Decisión: `/` → `Lanzar app` → `/acceso` → login/equipo → `teamBoardUrl` → `/tablero`. Repaso: board.mjs:29 y :129 (`./acceso`) resuelven bien desde /tablero; acceso.mjs:144 navega a teamBoardUrl; sin redirecciones a `/` que asuman el board. Servidores bajos a pedido (job-1 detenido, nada en 8788/4173); próximo e2e lo levanta el usuario desde terminal.
- T5 · S5 · done · parent inline · CTA de portada (public + artboard 03) a `./acceso`, probe nuevo de flujo + ajuste del probe de video, README con el flujo documentado → suite 53/53, diff-check limpio.

## Log

- L1. Original request verbatim: “La portada reemplaza a / y la app se muda a /tablero. Me gusta la 03-equipos-acceso, pero con una modificación: - El copy está feo. Utilizamos un tono neutro y no el imperativo. Vamos a reemplazar "Creá Operaciones de clientes, invitá por email y asigná responsables. Cada persona ve Mis tareas, el Tablero y sus Avisos" por "Crea tu tablero de tareas, invita por email y asigna responsables. Cada persona lee el tablero del proyecto, modifica sus tareas asignadas y recibe avisos personales.". También reemplazamos "Entrá al tablero" por "lanzar app". - "var la demo de ejemplo" se saca - El card de la derecha que muestra un poco la interfaz de la app, la vamos a cambiar por un video corto de la app en funcionamiento. Una muestra sin audio. Haz un video demo con playwright-cli + remotion - mostrámelo previamente para ver si lo apruebo”
