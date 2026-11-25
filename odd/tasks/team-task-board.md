# Standalone team task board
Branch: `feat/team-task-board` · Delivery: `auto-chain` · Chain: `feature-branch-chain` · Initial runner: Python 3 static server and Playwright
Forecast: more than 400 authored changed lines; split by complete work units, not by file type. No publishing authorized.

## Specs

- S1. “un talbero que funcione de forma independiente y no en google-sheets, aunque puede tener una estructura parecida en cuando a la visualización como celdas.”
- S2. “Vamos a deployar en cloudflare pages y utilziar su storage o kv (tiene que ser simple, dentro de todo, y ser multiusuario)”
- S3. “Aislamiento entre equipos como necesidad al comienzo.” “que pueda consultar el tablero de su equipo” “enlace por email”
- S4. “Tiene que tener facilidad de uso mobile.” “Está muy bien. El idioma de la app es español. acepto tu recomendación. Empezá la implementación”
- S5. “Notificaciones email y por whatsapp. También en la misma app, para los asignados a tareas.” “Si whatsapp tiene costo, no la usamos por ahora”
- S6. “Olvidate de la política, sería directamente para privados.” “Posibilidad de escala: primero contemplemos la chance de tener 100 usuarios (creo que no es una infra complicada para eso y con lo que hablamos, estamos).”
- S7. “Hagamos la demo de coordinación como habíamos hablado.” “y la un coordinador que necesite asignar tareas?” “que el worker codee.” Flujo acordado: crear una tarea desde el tablero, elegir responsable del equipo, guardar, y verificar que le llegue el aviso. Asunción: reutiliza `POST /api/equipos/:equipo/tareas` (coordinación) y avisos de T5; si falta exponer integrantes del equipo para el selector, se agrega endpoint de lectura acotado al equipo.
- S8. “Se debería poder elegir con qué rol y en qué equipo iniciar sesión (en el caso del ejemplo de Valentina, no se puede optar, a pesar de cumplir 2 roles en proyectos distintos).” “al refrescar, vuelve al rol por defecto (y al proyecto por defecto), y debería quedarse en el que se seleccionó.” “el cambio de rol que está en menú desplegable en el header se ve horrible. que quede más lindo.” Decisión: el rol deriva de la membresía del equipo elegido; todo el equipo ve nombres y roles; la selección se recuerda en este dispositivo (localStorage). Asunción: clave namespaced por usuario, validada contra la sesión; sin selección válida se usa el primer equipo.
- S9. “También, cualquier usuario debería poder iniciar un nuevo proyecto de cero, sin invitación de nadie. En ese caso, lo inicia como coordinador. Puede agregar otros coordinadores y también integrantes.” Decisión: alta por email con enlace (flujo actual); la coordinación invita por email; todo el equipo ve nombres y roles. Decisión de entrega: todo junto.
- S10. “mostrar un aviso tipo "tu sesión cambió, volvé a entrar" en vez del 403 genérico de coordinación.” Contexto: “Es el punto 1 - aparece VR y rápidamente se pisa con el usuario nuevo que cree (F)”. Dos cuentas en el mismo perfil comparten la cookie; el último login gana y la pestaña vieja queda con sesión ajena. Asunción: detección en cliente revalidando la sesión (foco/visibilidad y antes de mutar); ante cambio de usuario, aviso con enlace a acceso y bloqueo de mutaciones hasta reentrar.

## Tasks

- T1 · S1, S3, S4 · done · bounded writer (context backstop) · Spanish desktop/mobile UI implemented and browser-verified with sample data; e70eb540db8d0c572a02645b97233cc999162998.
- T2 · S2, S3, S6 · done · parent inline (writer quota) · Pages Functions, D1 membership, emailed one-time sign-in links and team access checks; 1520879d2eaf27e2d7a3c2d0a4a5b3f2c9e8d7a6b. Risk: item 2 (authentication and isolation), item 4 (atomic one-use redemption). Independent verification passed with no severe or major finding.
- T3 · S1, S2, S3, S4 · done · parent inline · task model in D1 with team-scoped reads, coordinator-only creation and assignment-scoped status updates; 85a3578 with the validation fix e6c823a. Risk: item 2 (authorization and isolation).
- T4 · S1, S2, S3, S4 · done · parent inline · the Spanish board reads and writes the API when signed in and keeps the fixture demo when signed out; 1c75b8b.
- T5 · S2, S5, S6 · done · parent inline · assignment notices in app and email; 67dc5a5 with the verification fix 2270a09. Risk: item 2 (per-member inbox isolation) and item 4 (concurrent assignment). Independent verification passed with three minors, all closed.
- T6 · S7 · done · bounded writer `gentle-ai-worker` (model override `gpt-6.2-sol` requested but not routable: `subagent_run` exposes no `model` param) · coordinator create-and-assign UI with team-member selector, validation errors, and notice verification; parent spot check 33/33 Node tests + `git diff --check` clean. Risk: item 2 (coordinator-only roster/create).
- T7 · S8, S9 · done · bounded writer `gentle-ai-worker` + verification continuation · elegir equipo/rol al entrar + header + persistencia en dispositivo + crear equipo desde cero como coordinación + gestionar coordinadores e integrantes por email; parent spot check 39/39 Node tests + `git diff --check` clean. Risk: item 2 (open bootstrap + roster auth).
- T8 · S10 · done · bounded writer `gentle-ai-worker` · aviso de sesión cambiada con reentrada y bloqueo de mutaciones; parent spot check 49/49 Node tests + `git diff --check` clean. Risk: none (client notice; server auth unchanged).

## Log

### L1 — Original request

> Toma la idea de../google-sheets-notifications y planifiquemos juntos un talbero que funcione de forma independiente y no en google-sheets, aunque puede tener una estructura parecida en cuando a la visualización como celdas. Planifiquemos y luego probamos diseños con gentle-design. Vamos a deployar en cloudflare pages y utilziar su storage o kv (tiene que ser simple, dentro de todo, y ser multiusuario)

### L2 — Product constraints

> Aislamiento entre equipos como necesidad al comienzo. Usuarios principales: funcionarios políticos gestionando equipos de trabajo.
> Tiene que tener facilidad de uso mobile. Notificaciones email y por whatsapp. También en la misma app, para los asignados a tareas.
> Vamos a delinear el producto así. De lo simple a lo complejo.
> Posibilidad de escala: primero contemplemos la chance de tener 100 usuarios (creo que no es una infra complicada para eso y con lo que hablamos, estamos).

### L3 — Revised audience, channels and visibility

> Olvidate de la política, sería directamente para privados. whatsapp hace problema igual para mandar un mensaje?

> Si whatsapp tiene costo, no la usamos por ahora

> que pueda consultar el tablero de su equipo

### L4 — Implementation approval and design choice

> Está muy bien. El idioma de la app es español. acepto tu recomendación. Empezá la implementación

Accepted desktop artboard: `design/team-task-board/02-grid-and-detail.html`; accepted mobile companion: `design/team-task-board/03-mobile-my-tasks.html`. `01-grid-first.html` is an alternative, not an implementation target. Membership rules follow the agreed design: members read the entire current team board, update only assigned tasks; a coordinator manages the team. D1 recommended over KV; one database with explicit team scoping. No production data, real login, email, or deploy in T1. Existing prototypes stay separate from the app. The local repository is unborn (no commits); the approved design files predate this implementation and remain separate from the first work unit.

### L5 — T1 verification and delivery decision

The Spanish UI and fixture behavior are implemented on `feat/team-task-board` and verified locally. Worker RED: `node --test tests/board.test.mjs` exited 1 with `ERR_MODULE_NOT_FOUND` before implementation. GREEN and parent spot check: both ES modules passed `node --check`, 5 tests passed. The HTTP preview returned 200. Playwright verified the real app at 1440, 851, 850, 390 and 320 CSS pixels: Spanish document and desktop/mobile start views, all six team rows versus two assigned, teammate read-only view, own status update and reload reset, notice targeting/focus, and no horizontal mobile page overflow or JS page errors. Gentle Design links the running local preview. T1 is 545 authored lines including tests and README; initial assessment was unavailable because the files are untracked. No native review started. Awaiting the review-slice strategy before the first work-unit commit; no push, pull request or deploy authorized. The UI still uses fixtures: no real credentials, data, team isolation or email.

### L6 — Delivery strategy selected

The user selected “Entregas encadenadas en la rama de trabajo (recomendado)”. Use `feature-branch-chain`, preparing complete UI, access, task data, and notification work units locally. The verified, cohesive frontend is 545 authored lines; do not separate tests or documentation purely to meet the advisory threshold. This selection does not authorize push, PRs, or deploy.

### L7 — Frontend work unit closed

Local root commit `e70eb540db8d0c572a02645b97233cc999162998` contains the Spanish responsive UI, its tests and README. `git diff --cached --check` passed; no other files were staged. The pre-commit native assessment could not classify untracked changes. Native assessment of the committed range requires a base ref and the root commit has no parent; review status is unavailable, not approved or declined. The preview remains available at `http://127.0.0.1:4173/`. Risk: none for T1 (sample data and UI only). T2 is gated on the sign-in flow for invitees: an email link usable with any mailbox, or an organization-managed account. No review, push or deploy occurred.

### L9 — T2 closed

The delegated writer hit a model quota and stopped after writing only a README draft and an unused SQLite adapter; the parent implemented T2 inline, replaced the draft documentation with the real behavior and removed the orphan adapter. Local commit `1520879` (amended from `92daf67`) contains the access model, the Pages Functions, the invitation page, the local harness, the tests and the documentation. Native assessment of the committed range against `e70eb54` returned risk `high` with `reviewDue: false` (`under_budget`), so no native review was started; the plan required one independent verifier, which reported no severe or major finding across cross-team reads, link reuse, origin handling, token exposure, client-controlled authorization, SQL parameterization and test strength. Two minor items from that report were closed in the same commit: a committed test for the cooldown after redemption and hostile team identifiers, plus a guard for the narrow race where the member row disappears between the redemption transaction and the lookup. Browser verification over real HTTP through `tools/dev-server.mjs` confirmed: generic message for the requested address, the fragment removed from the address bar, one-time redemption, only the member's own teams listed, a foreign team answering 404 and logout answering 401. Not verified: real D1 concurrency, real email delivery, browser `__Host-` cookie enforcement on a plain-HTTP origin, and the Cloudflare Pages runtime (no Wrangler available). Real sends and any deployment remain unauthorized. Risk: item 2 and item 4 apply to this unit.

### L13 — T5 closed: assignment notices

Assigning or reassigning a task writes an in-app notice for the new responsible member and sends them an email in the background; the task save never waits for the provider. `GET /api/avisos` lists only the signed-in member's notices and `POST /api/avisos/:aviso/leido` marks only their own notice read. The Spanish board shows the banner in Mis tareas, lists the inbox, opens the assigned task and marks the notice read. Commit `67dc5a5`.

Native assessment of `1c75b8b..67dc5a5` returned risk `high` with `reviewDue: false` (`under_budget`), so no native review was started; the independent verifier reported no severe or major finding across inbox isolation, email resilience, client fields, SQL parameterization and test strength. Three minors were closed in commit `2270a09`: the client only marks a notice read after the server confirms it and ignores unknown ids, regression tests cover reassignment to a different person and hostile identifiers, and the unused `avisoLink` helper was removed.

Browser verification on a clean local harness confirmed the whole loop: the coordinator signed in, created `TSK-M25NMD` assigned to the member, the simulated email carried the assignment subject, and the member on a 390px viewport saw the banner in Mis tareas, listed the inbox, opened the task and left the notice marked read, with no page errors. Not verified: real D1 concurrency, real email delivery, browser `__Host-` enforcement on a plain-HTTP origin, the Cloudflare Pages runtime, and real concurrent editors.

### L10 — T3 closed: tasks on the server

`migrations/0002_tareas.sql` adds a task table bound to one team with one responsible member, and `functions/_shared/tareas.mjs` implements the team-scoped task API: any member reads the board of their team, only coordination creates or reassigns tasks, a member may change only the `estado` of a task assigned to them, and a task of another team answers 404. The task suite covers those rules with nine tests; the first execution was already green, so no RED was captured for this unit. Commit `85a3578`. Risk: item 2.

### L11 — T4 closed: the board reads the real data

`public/board-api.mjs` exposes the same surface as the fixture model, so the rendering did not change: with a session the board loads the member's team from the API and saves status changes on the server; without one it stays in the demo and says so. A team selector appears when the member belongs to more than one team. Commit `1c75b8b`. Browser verification over the local harness confirmed, at 1440 and 390 CSS pixels: the demo with six fixture tasks, the signed-in board with the three real tasks of the team, a status change persisted on the server, a foreign team answering 404, tasks without a due date shown as "Sin fecha", the empty inbox explaining that there are no live notifications yet, and no horizontal overflow on mobile.

### L12 — Second verification and the fixes it produced

Native assessment of `1520879..1c75b8b` returned risk `high` with `reviewDue: false` (`under_budget`), so no native review was started; the independent verifier reported no severe or major finding across cross-team reads and writes, least privilege, client-supplied fields, client-side reliance, SQL parameterization and test strength. It did report three minor validation gaps in task creation: an invalid priority was coerced instead of rejected, unknown fields were ignored instead of refused, and `2026-02-30` was accepted as a date. All three were closed in commit `e6c823a` with a new test asserting that rejected input leaves the stored rows untouched. Not verified: real D1 behavior, real email delivery, browser `__Host-` enforcement on a plain-HTTP origin, the Cloudflare Pages runtime, and real concurrent editors, where the last write wins as the README states.

### L8 — Sign-in decision

> enlace por email

Use single-use expiring links for pre-provisioned invitees. Keep team membership many-to-many, checked server-side on every team read. Use D1 transactions for redemption and a configurable transactional email sender. Real external sends and deploy remain out of scope here. Preview from T1 stays explicitly a fixture demo; T3 will connect the real board.

### L14 — Post-T5 UI fixes (logged late)

> al ingresar con el link de acceso no se redirige al tablero, o bien, debería mostrar un botón para ir a "mis tareas"

> Faltan detalles visuales: los badges de prioridad deberían tener un código de color, un poquito de profundidad con sombreado sutil.

> Cuando se pone "aplicar cambio", debería verrerse e l detalle de la tarea. Sacale además, el recuadr al input múltiple. Agrega un feedback visual con animación simple.

> La vista de "mis tareas" y la de "tablero de equipo" se ven iguales. Deberíamos tener algún cambio. Por ejemplo, la vista de "tablero de equipo debería ser más escueta, y sin posibilidad de "ver y actualizar" mis propias tareas, ya que para eso, se pisa con la funcionalidad de "mis tareas". Entiendo que deberían verse más tareas de los demás miembros de equipo. Agrega unos datos sintéticos para apreciar bien la vista. Pueden verse el detalle de las tareas, pero no cambiar su estado. Solo puede cambiarse el estado en "mis tareas".

> El cuadro azul todavía encierra el título de la tarea en el detalle de la tarea cuando se cambia la visualización de una tarea a otra.

> El que se cierre el detalle de la tarea con el cambio de estado debe estar en mobile solamente. En desktop no puede cerrarse todo porque el layout shift es mucho y no tiene sentido.

> En la pantalla de acceso siguen los recuadros azules en el título y la sección completa

> agrega un "close" con "x" para cerrar el detalle de tarea.

Implemented inline before T6 (uncommitted): access CTA to `/?vista=mis-tareas`, priority badges, mobile-only detail close on save, pointer-focus ring suppression with keyboard focus preserved, read-only Team view vs editable My tasks, synthetic coworker fixtures, desktop/mobile `×` close. Verified with isolated Chromium smoke + 32 Node tests; native assess unassessable (untracked files).

### L15 — Coordination demo authorized to worker

> Hagamos la demo de coordinación como habíamos hablado. Que el worker trabaj

> que el worker codee.

> orquesta a gentle-shell con un agente gpt-6.2-sol para implementar

> Continua las tareas

T6 covers the agreed coordinator loop only: Tablero del equipo → Nueva tarea → elegir responsable → guardar, then assignee notice check. No push, PR, deploy, or real sends authorized. Model override `gpt-6.2-sol` requested; `subagent_run` in this session exposes no `model` parameter, so T6 runs on the configured `gentle-ai-worker` model unless the runner resolves otherwise.

### L16 — T6 worker result and parent verification

Worker `gentle-ai-worker` returned S7 passed: coordinator-only roster endpoint + Nueva tarea dialog, invalid saves preserve rows/notices/mail count, non-coordinator sees no form. TDD RED `tests/tareas.test.mjs` 10/11 then GREEN 11/11; full suite 33 passed; isolated Chromium smoke 7 scenarios passed. Parent reran `node --test tests/*.test.mjs` (33 passed) and `git diff --check` (clean). Running harnesses on 8788/8789 predate T6 code and still serve the old routes until restarted; restart reseeds the in-memory DB and invalidates prior sessions/links.

### L17 — Team/role scope decided

Decisions: padrón visible para todo el equipo (nombres y roles); invitación por email con enlace; persistencia en este dispositivo; entrega todo junto.

### L18 — T7 closed

Worker implemented team pick at access with per-team role, polished header switcher, per-user localStorage persistence with validation/fallback, self-serve creation as coordinator, coordinator email-invites, full-team roster visibility, coordinator-only mutations, ordered migration `0004`. TDD RED 6 expected failures then GREEN 39/39; isolated Chromium smoke 6/6 (keyboard timeout proven CDP artifact; OS-level Enter/Space/Escape verified). Parent reran suite 39/39 + diff clean. Not verified: production D1, real mail, Pages runtime. No commit/push/PR/deploy.

### L19 — Session-overwrite fix authorized to worker

> Armá el fix e implementalo con wl gentle-worker

T8: ante cambio de usuario de sesión entre pestañas, mostrar aviso de sesión cambiada con enlace a acceso en vez del 403 genérico, y bloquear mutaciones hasta reentrar.

### L20 — T8 closed

Worker: la pestaña vieja detecta el cambio al recuperar foco/visibilidad o antes de guardar; bloquea crear/actualizar, enfoca «Tu sesión cambió en otra pestaña.» con enlace «Volvé a entrar» a ./acceso; un 403 con sesión cambiada muestra ese aviso, un 403 genuino conserva su mensaje. TDD RED 8/8 fallos esperados luego GREEN 16/16 en board; suite final 49/49; Chromium aislado 1/1 con dos logins en un perfil. Parent: 49/49 + diff limpio. Detección cliente, auth del servidor intacta. Sin commit/push/PR/deploy.
