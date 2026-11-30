# Board feedback and notifications
Branch: `fix/tablero-feedback-avisos` · Delivery: `ask-on-risk` (local only) · Runner: Node 25, `node --test tests/*.test.mjs`.
Forecast: roughly 850–1,200 authored changed lines across independent commits; split at work-unit boundaries, not by file type.

## Specs
- S1: Que al eliminar integrantes y generar el efecto de que sus tareas queden sin asignar, se actualice la vista del dashboard con el nuevo estado. Lo mismo al cambiar el nombre de usuario y cualquier otro cambio de estado que requiera que el dashboard cambie.
- S2: El input del dormulario dentro de "ajustes", para vas a cambiar el nombre de usuario visible no tiene padding ni se adecua correctamente al diseño. Mejoralo.
- S3: que en la row de cada tarea aparezcan también los botoncitos con íconos de editar y elimanar, tal como están en el card de detalle de tareas
- S4: que todas las transicione sdonde aparece el card de detalle de tarea estén animadas (desktop y mobile) - también anima el card que se despliega a partir del click en el usuario. También, anima todos los efectos secundarios que se generan a partir de eso (corrimiento o ensanchamientos, etc..)
- S5: que el card que se despliega desde el usuario sea un 30% más ancho
- S6: que se note en el ícono de los integrantes de equipo, que es un botón.
- S7: el placeholder "No hay tareas para mostrar en esta vista. Consultá el tablero del equipo." aparece incluso cuando estás viendo el tablero vacío del equipo
- S8: analicemos la posibilidad de poner una notificación cuando se asigna una tarea a un usuario que está en línea.
- S9: no se envía el mensaje opcional al invitar a un nuevo integrante al equipo
- S10: no se envía un aviso por mail de la eliminación de la tarea.
- S11: analiza si el link de los emails que se envien tienen que ir con token para que pueda ingresarse al dashboard con 1 click
- S12: el "avisos" en el header o el footer (mobile), tiene que tener un badge chiquito y sutil de notificación cuando hay un aviso pendiente de ver
- S13: No utilices el id de la tarea cuando te diriges al usuario. Mensajes tipo "Te asignaron la tarea TSK-3W9WZA" solo generan confusión. Usa el título.
- S14: la entrada "acceso" en el menu que se despliega desde el nombre de usuario no tiene sentido, ya que las opciones de cambiar de equipo o cerrar session están en el mismo card. Eliminala (o evalúa si aportaría algo que se me esté escapando-acepto sugerencias)
- S15: Dispara subagentes con cada item

## Tasks
- T1 · S10, S13 (server) · delegated: disjoint mail/API unit · done · commit 77eb421
- T2 · S1, S9 · delegated (finished inline after token exhaustion): live-board mutation sync and roster form · done · commit 66e682d
- T3 · S2, S3, S5–S7, S12–S14 (UI) · inline: shared board DOM and CSS · done · commit 2ffb700
- T4 · S4 · inline: shared renderer and CSS · done · commit 59a4a6d
- T5 · S8, S11 · analysis only, no implementation · done · see L3; L4 resolved both
- T6 · S8 · inline (workers token-less): visible-tab notice polling · done · commit d128427
- T7 · user report L6 · inline: openNotice reloads the board; the poll reloads tasks on new notices · done · commit d3766a1

## Log
### L1
feedback:
 - Que al eliminar integrantes y generar el efecto de que sus tareas queden sin asignar, se actualice la vista del dashboard con el nuevo estado. Lo mismo al cambiar el nombre de usuario y cualquier otro cambio de estado que requiera que el dashboard cambie.
 - El input del dormulario dentro de "ajustes", para vas a cambiar el nombre de usuario visible no tiene padding ni se adecua correctamente al diseño. Mejoralo.
 - que en la row de cada tarea aparezcan también los botoncitos con íconos de editar y elimanar, tal como están en el card de detalle de tareas
 - que todas las transicione sdonde aparece el card de detalle de tarea estén animadas (desktop y mobile) - también anima el card que se despliega a partir del click en el usuario. También, anima todos los efectos secundarios que se generan a partir de eso (corrimiento o ensanchamientos, etc..)
 - que el card que se despliega desde el usuario sea un 30% más ancho
 - que se note en el ícono de los integrantes de equipo, que es un botón.
 - el placeholder "No hay tareas para mostrar en esta vista. Consultá el tablero del equipo." aparece incluso cuando estás viendo el tablero vacío del equipo
 - analicemos la posibilidad de poner una notificación cuando se asigna una tarea a un usuario que está en línea.
 - no se envía el mensaje opcional al invitar a un nuevo integrante al equipo
 - no se envía un aviso por mail de la eliminación de la tarea.
 - analiza si el link de los emails que se envien tienen que ir con token para que pueda ingresarse al dashboard con 1 click
 - el "avisos" en el header o el footer (mobile), tiene que tener un badge chiquito y sutil de notificación cuando hay un aviso pendiente de ver
 - No utilices el id de la tarea cuando te diriges al usuario. Mensajes tipo "Te asignaron la tarea TSK-3W9WZA" solo generan confusión. Usa el título.
 - la entrada "acceso" en el menu que se despliega desde el nombre de usuario no tiene sentido, ya que las opciones de cambiar de equipo o cerrar session están en el mismo card. Eliminala (o evalúa si aportaría algo que se me esté escapando-acepto sugerencias)

Dispara subagentes con cada item

### L2
Routed through one explorer. Several items share the same renderer and stylesheet, so dependent writers are serialized; mail and board state have disjoint source and test paths. Online assignment and tokenized email links are proposal only. The existing Spanish product language and coordinator-only write permissions remain in place. For deletion mail, the recipient assumption is the currently assigned member of the same team, if any; no link to the deleted task.

### L3
Verified evidence: `node --test tests/*.test.mjs` → 96 pass / 0 fail (Node v25.5.0); `node --check` on every touched module; `git diff --check` clean. T1 ran RED (3 failing pinned strings + missing deletion mail) before GREEN (31 pass in its focused suite). T3 ran RED (8 failing assertions) before GREEN. T4 ran RED (1 failing S4 test) before GREEN; browser check on the local harness caught a real runtime defect the model tests cannot reach (missing `let detailCloseTimer/lastRenderedSelection` declarations from an atomic edit failure) — fixed and re-verified in the browser: 8 team rows with edit/delete actions, animated detail close with grid collapse to `minmax(0,1fr) 0px`, profile panel 390px with `panel-in`, settings input `padding: 10px`, fresh mobile expansion `expand-in`, nav badge shown/hidden by pending notices, `✉ Acceso` gone. Screenshots: `.playwright-cli/page-2026-11-30T15-12-*.png`.
Slice boundary: 4 work-unit commits on `fix/tablero-feedback-avisos` (77eb421, 66e682d, 2ffb700, 59a4a6d), ~515 authored changed lines past main. Delivery strategy `ask-on-risk`: no push/PR until the user asks.

S8 proposal (no implementation — user decision pending): there is no presence today; sessions are 7-day rows and notices load once. Cheapest sound step: poll `GET /api/avisos` on focus/visibility plus a light interval while the tab is visible, surfacing through the new S12 badge and the existing assignment banner — "en línea" means tab open. True instant delivery needs Durable Objects + WebSocket (new paid-plan infra); Web Push adds VAPID keys, a service worker and subscription storage, and email already covers the away case. Recommended: focus/visibility polling first.

S11 proposal (no implementation — user decision pending): task emails currently link the landing and rely on the cookie session. A 1-click deep link is feasible by reusing the existing single-use 15-minute challenge: link `/tablero#token=<nuevo>&equipo=<equipo de la tarea>`, auto-redeem on load, land on the task; if the same member is already signed in, skip the redeem and just deep-link; if another member is signed in, ask before switching. Keep the token in the fragment (scanner-prefetch risk stays as low as access links). Tradeoff: it replaces the deliberate "Confirmar acceso" consent step documented in the README for task emails (access links keep their confirmation), so it is a product decision, not a technical blocker. Deletion emails stay link-less (the task no longer exists).

Post-close assess over `fix/tablero-feedback-avisos` (base 33da19a): native tier medium (`executable_change` in `functions/_shared/avisos.mjs`), `reviewDue: false`, reason `under_budget`; writer self-verification stands, no independent verifier (no Task Size high-risk item). The pending slice boundary stays for a future publish decision.

### L4
User decision on the two proposals: «S8: Hagamos la notificación al usuario en lína por polling con el alcance que proponés (no instantaneo real ni web push). S11: olvidate. Lo dejamos como está. Por algo pedimos "confirmar acceso" El worker está sin tokens. Implementá todo inline» — S8 approved (focus/visibility + 30s visible-interval polling surfaced through the S12 badge and the assignment banner; no sockets, no Web Push), S11 dropped by design (the deliberate Confirmar acceso step stays). T6 opened for S8, implemented inline (workers token-less).

### L5
T6 verified: `node --test tests/*.test.mjs` → 98 pass / 0 fail (RED first: 2 failing S8 tests). Browser e2e on the local harness proved the full path with a real second actor: Valentina's tab open in one session; in a second browser session she invited `nuevo.coordinador@ejemplo.com` as coordinator, the invitee redeemed their link and reassigned TSK-006 to her; the simulated assignment email appeared, and on focus Valentina's tab showed the badge (「1」) plus the toast "Te asignaron la tarea Preparar la encuesta de seguimiento" without any reload. Two earlier e2e attempts correctly produced no notice (self-assignment and a no-op reassignment polluted by the first attempt) — server rules held. Slice now 6 commits, ~646 authored changed lines past main; delivery decision still open (no push/PR).

### L6
User report, verbatim: «Vamos bien pero hay un detalle todavía. Al asignarse una nueva tarea a un integrante, ese integrante recibe la notificación correctamente y a tiempo. Al antrar en "avisos" y tocar "ver en mis tareas", debería ver en "mis tareas" la nueva tarea, pero esta no aparece hasta refrescar la página.» — T7: the notice-only poll leaves the task list stale, and openNotice switches to Mis tareas selecting a task the model never loaded. Fix both: openNotice reloads the board behind the notice, and the poll reloads tasks whenever new unseen notices appear.

### L7
T7 verified: RED first (3 failing: the new openNotice test, the re-pinned request order, the poll wiring assert) → GREEN `node --test tests/*.test.mjs` 100/100. Browser e2e with two sessions and an anti-reload marker: the new coordinator (invited in-session, message included) reassigned TSK-006 to Valentina; on focus her open tab reloaded tasks with the notice — TSK-006 appeared in Mis tareas before opening the notice — and Avisos → Abrir tarea landed on the task detail («Preparar la encuesta de seguimiento»), badge back to 0, marker alive: zero page reloads. Screenshot: `.playwright-cli/page-2026-11-30T16-1*.png`.
