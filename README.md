# Team task board

A dependency-free, Spanish-language team board prototype plus a real email-link access service for Cloudflare Pages Functions and D1. The runnable app lives in `public/`; approved design artifacts remain separate in `design/`. **A landing page at `/` introduces the app and links to access; the board at `/tablero` uses fixture data when signed out and loads your team's tasks after sign-in. Flow: `/` → `Lanzar app` → `/acceso` (email link, team pick or creation) → `/tablero`.**

## Local preview

From the repository root, run:

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory public
```

Open `http://127.0.0.1:4173/` for the landing page and `http://127.0.0.1:4173/tablero.html` for the demo board. This simple static server does not apply `public/_redirects`, so the extensionless `/tablero` URL works on the local harness below and on Cloudflare Pages, not here. Stop the preview with Ctrl+C. No installation or build is needed. Serve over HTTP rather than opening the HTML file directly, because the app uses ES modules. This static preview does **not** run the access API.

For the access flow, run the local harness instead:

```sh
node tools/dev-server.mjs
```

It serves the same static files and the real Pages Functions on `http://127.0.0.1:8788/`, backed by Node's built-in SQLite instead of D1. Use `PORT=0 node tools/dev-server.mjs` to let the OS pick an open loopback port. Access, invitation and assignment emails are simulated in the terminal — recipient, subject and the whole body, so an invitation's optional message shows up there — and nothing is sent. It seeds `valentina.ruiz@ejemplo.com` as coordinator of **Operaciones de clientes** and as a member of a second team, plus `integrante@ejemplo.com` and other members with their own assignments in Operaciones. The local database is in memory: restarting loads the fixtures and discards local edits and sessions.

Open the link from the simulated email, choose **Confirmar acceso**, then select the team you want to enter. Each choice shows your role there. The header shows the active team and role; open it to change teams or view **Integrantes del equipo**. The browser remembers the choice after a reload or a later visit on the same device. A direct visit to `/tablero` keeps the viewport-based view defaults below. Tabs in the same browser profile share a session. If another account signs in, the older board tab checks the signed-in member when it regains focus, becomes visible or tries to save a task. When the member has changed, the tab stops accepting task changes and shows **Tu sesión cambió en otra pestaña.** Select **Volvé a entrar** to return to access.

## Demo flows

- Above 850 CSS pixels, the initial view is **Tablero del equipo**: nine fixture tasks in a compact grid with assignees. Paula's task is initially selected. All task details, including your own, are read-only in this view.
- At 850 pixels or below, the initial view is **Mis tareas**: two assignments in cards with expandable details. Bottom navigation opens the team's compact list or the sample inbox.
- Priority labels are visible in the grid, cards, and desktop detail: **Alta** (red), **Media** (amber), and **Baja** (green). Status labels carry a subtle per-state color in the grid, cards, and detail: **Por hacer** (neutral), **En curso** (violet), **En revisión** (amber), **Hecha** (green), **Cancelada** (gray).
- In **Mis tareas**, open one of Valentina's tasks, choose a status, then select **Aplicar cambio de ejemplo**. On success a confirmation appears: the detail closes on mobile and stays open on desktop. A failed save leaves the detail open. Select **×** to close any open task detail manually. The signed-in board uses **Aplicar cambio** and keeps the change after reload.
- Open **Avisos** — its entry carries a subtle badge while something is pending — or follow the new-assignment banner in **Mis tareas**, then select **Abrir tu tarea**. This opens `OPS-042` in the signed-out demo. While a signed-in tab is open, the page checks for new avisos every 30 seconds and again whenever you come back to it; a new assignment updates the badge, shows a quiet toast with the task's title and reloads the task list, so it is already in **Mis tareas**. "Online" here means the page is visible — no sockets and no Web Push; the email remains the async channel. Signed in, opening a notice deletes it and lands on its task in **Mis tareas**: the inbox only keeps what you have not seen yet, and the board reloads behind the notice so a fresh assignment shows without a page refresh.
- For the coordination demo, sign in as Valentina through the local harness. In **Tablero del equipo** → **Nueva tarea**, enter a title, pick **Integrante Norte** as **Responsable**, and select **Guardar tarea**. The new task appears on the board. Check the simulated assignment email in the terminal, then sign in as `integrante@ejemplo.com` in a separate browser session to see and open the assignment in **Avisos**. From any team-view detail, **Ver en mis tareas** opens your own task in **Mis tareas**. A signed-in coordinator also gets a pencil **Editar** control in the team view: it reopens the same dialog preloaded with the task and saves through the task API; an edit that keeps the responsible member leaves an edit notice and sends the assignee its own email. A task can also be saved without a responsable, and the **Responsable** selector itself offers **Invitar un nuevo integrante**: a modal collects name, email, role and an optional message for the invitation email, and the invitee shows up as **pendiente de confirmación** (selector and roster) until they redeem the same single-use 15-minute link as the roster. The roster's own **Invitar por email** form collects the same optional message. In the team view, coordination also gets an **Actualizar el estado** control on every task detail; the assignee keeps their own control in **Mis tareas**. Coordination can delete a task in **any status** from the team board: an **Eliminar** control, visible to coordination only on the team-view detail, asks for confirmation and removes the task for the whole team, and the assignee — if any, and not the actor — receives a deletion email. Selecting a row (or a mobile card) opens its detail; coordination also gets **Editar** and **Eliminar** icon buttons on every team row, with the same guards and confirmations as the detail card, and a tap inside an open detail never toggles it.
- Resizing changes the presentation while retaining the active view, task selection and current changes. Reloading the signed-out demo chooses the initial view for the new viewport and restores the fixtures. A signed-in board keeps the selected team.
- Detail cards (the desktop panel and the mobile cards), the user menu, the team switcher and every dialog animate their appearance; the table widening beside the desktop detail animates with them, and a fresh mobile expansion slides in once. `prefers-reduced-motion` disables all of it. Removing an integrante or changing your visible name reloads the board in place: released assignments show as **Sin asignar** and rows carry the new name without a page reload. The header's user menu dropped its **Acceso** entry: switching teams, creating a team and signing out — which returns to access — already cover it.

All user-facing text, accessible labels, sample content and formatted dates use Spanish; dates use `es-AR` and a fixed UTC timezone. Names, tasks and the October 2026 dates are fictional examples, not live information.

## Architecture and limits

- `public/board-state.mjs`: fixture data, Spanish labels, date formatting and the public model controls (`createBoard`, `navigate`, `selectTask`, `openMyTask`, `updateStatus`, `openAssignment`, snapshots and visible tasks). It is DOM-independent and is the seam for a future API-backed data source.
- `public/board.mjs`: rendering, responsive layout selection, focus handling, user interaction and the visible-tab notice poll.
- `public/board.css`: responsive styling, visible focus, reduced-motion support and touch-sized controls.
- `public/index.html`: the landing page: neutral hero, the three access steps and a single **Lanzar app** link to `./acceso`, with a short silent video of the app.
- `public/tablero.html`: the semantic app shell of the board and a visible demo disclaimer, served at `/tablero`.
- `public/tablero-demo-corto.webm`: the 20-second silent landing-page tour. Follow OPS-042 from its assignment notice to the “En curso” status on the team board. The matching artboard uses the same film.
- `public/_redirects`: rewrites `/tablero` to `/tablero.html` on Cloudflare Pages so the landing link works without the extension.
- `public/acceso.html` and `public/acceso.mjs`: email sign-in, team selection and self-serve team creation.
- `public/board-api.mjs`: the API-backed data source, with the same surface as the fixture model.
- `functions/`: Pages Functions for the access service (`/api/*`).
- `migrations/0001_access.sql`: teams, invited members, memberships, login challenges and sessions.
- `migrations/0002_tareas.sql`: tasks, with one team and one responsible member each.
- `migrations/0003_avisos.sql`: per-member notices (`asignacion` and `edicion`) that cascade away with their task.
- `migrations/0004_equipos-bootstrap.sql`: pending email invitations, acceptance on verified redemption and cleanup on membership removal.
- `migrations/0005_pending-task-assign.sql`: pending task reservations and assignment when an invitation is redeemed.
- `tools/`: local development harness and the SQLite adapter that also backs the tests.

Changes to the demo board exist only in the current page's memory and reset on reload. Other members' status updates are rejected by the local model, and snapshots are defensive copies. **This is fixture-level UX, not real authorization.** When the visitor has no session the board stays in demo mode; with a session it reads and writes the signed-in member's team through the API. The signed-in coordinator can create, edit and assign tasks from the Team view, save a task without a responsable, invite a new integrante from the responsable selector, change any task's status and delete tasks in any status; the inbox shows only the signed-in member's unseen notices. Nothing is deployed and no provider account is verified.

## Deterministic checks

Node.js with native ES modules, `node:test` and `structuredClone` is required. No test dependencies are installed.

```sh
node --test tests/board.test.mjs
node --check public/board.mjs && node --check public/board-api.mjs && node --check public/board-state.mjs && node --test tests/board.test.mjs
```

The board tests cover Spanish document/navigation, initial breakpoint behavior, team visibility versus assignment filtering, accepted/rejected status changes with unchanged rejected state, notice targeting, per-user selection precedence and fallback, account changes before or during task writes, `openMyTask` view switching with the foreign-task guard, live coordinator edits through PATCH, live coordinator deletion of tasks in any status (accepted, rejected and refused without a request), the coordinator status control on the team board (including the integrante refusal), the keyboard-only focus ring on `tabindex="-1"` targets, row/card clickability with the coordination row actions wired ahead of the row toggle, and the responsable selector's invitation flow, plus the visible-tab notice polling (model refresh and page wiring) and opening a notice reloading the board behind it. They exercise the exported model and inspect the document; they do not replace browser verification.

The access and task tests need Node.js v25 with built-in `node:sqlite` (experimental) and no network access:

```sh
node --test tests/access.test.mjs
node --test tests/tareas.test.mjs
node --test tests/avisos.test.mjs
node --test tests/*.test.mjs && node --check public/acceso.mjs && git diff --check
```

They call the Pages handlers with `Request`/`Response`, run the real migrations and parameterized SQL against the in-memory SQLite adapter (ordered transactional batches) and mock outbound `fetch`. The access tests cover neutral email responses, origin rejection, link expiry and single use, cooldown, membership isolation, logout, email verification before creating a team, invalid creation leaving state unchanged, coordinator-only roster changes, the new-task-dialog invitation flow (invite, redeem, membership, board access, no auto-login), and invitations with a name and optional message that stay **pendiente de confirmación** for coordination only. The invitation email carries the coordinator's name, the team, the invited name and the optional message — standard invitation text when the message is empty — over the same single-use 15-minute `#token=` link, which the tests also prove stays redeemable exactly once. The task tests also cover active roster visibility (with the coordinator-only `pendientes` field), membership removal revoking assignments and notices, team-scoped tasks, coordinator-only creation, creation without a responsable, coordinator-only deletion of tasks in any status with rejected deletions leaving rows and notices intact, the assignee's deletion email (sent, skipped for self or unassigned, silent on rejected deletes), and title-first notice and email copy, assignee validation and authorized status changes. The notice tests cover the notice and email on assignment, the `edicion` notice and its distinct email on coordinator edits, the silence on status-only and content-free coordinator edits, the reassignment flow when the responsible member changes, per-member inbox isolation, deleting a notice on open with the legacy read-mark kept working, the unseen-only listing and the anonymous case. This does not emulate the full Cloudflare runtime, real email delivery or browser cookie enforcement.

## Access service (email links)

### Configuration

Cloudflare Pages serves `public/` as the static output; `functions/` at the repository root provides the API. `public/_routes.json` routes only `/api/*` to Functions, so `/`, `/tablero` and `/acceso` stay static pages, and `public/_redirects` rewrites `/tablero` to `/tablero.html`.

| Binding / variable | Purpose |
| --- | --- |
| `DB` | D1 database with migrations `0001_access.sql` through `0005_pending-task-assign.sql` applied, in order. |
| `APP_ORIGIN` | Exact canonical origin of the deployment, without a trailing slash. Requests from any other origin are rejected. |
| `MAIL_FROM` | Configured sender, for example `Tablero <acceso@example.com>`. |
| `RESEND_API_KEY` | Secret for the mail provider. Never commit it. |

To use Wrangler instead of the in-memory harness, apply the migrations and run Pages with the `DB` binding:

```sh
npx wrangler d1 execute DB --local --file=migrations/0001_access.sql
npx wrangler d1 execute DB --local --file=migrations/0002_tareas.sql
npx wrangler d1 execute DB --local --file=migrations/0003_avisos.sql
npx wrangler d1 execute DB --local --file=migrations/0004_equipos-bootstrap.sql
npx wrangler d1 execute DB --local --file=migrations/0005_pending-task-assign.sql
npx wrangler pages dev --d1 DB --local-protocol https
```

`wrangler.toml` carries the binding and the placeholder database id. No Wrangler executable was available in this environment, so no Pages runtime check was performed here.

### Create a team, choose a role and manage members

1. To start from zero, enter your email at `/acceso` and choose **Empezar sin invitación**. Open the email and select **Confirmar acceso**; then enter the team name and your display name and select **Crear y entrar**. The verified account becomes the team's first coordinator. If already signed in, use **Crear un equipo** at `/acceso` or in the header switcher. Your display name is shared across your teams.
2. Roles (`coordinador` or `integrante`) belong to a membership, not an account. The board picks a valid `?equipo` first, then a valid last selection saved in `localStorage` under `norte:equipo:<user id>`, then the first team in the live session. Storage contains only a team id; neither storage nor the URL grants permission.
3. Everyone in the team can see the active roster's names and roles. Coordination can invite by email as **Coordinación** or **Integrante**, change roles, or remove members. An invitation does not grant access to existing sessions until the recipient successfully redeems a link. If a fresh email is throttled, use the last unexpired link or request a new one from access after the cooldown. A first-time invitee's initial display name is the part of their email before `@`, unless the coordinator provided a name in the invitation modal (which then becomes the provisioned display name without ever replacing a chosen one); the roster does not expose email addresses of members. Pending invitees appear only in coordination's views — the roster and the responsable selector list them as **pendiente de confirmación** with the invited address, and `GET /api/equipos/:equipo/integrantes` carries a `pendientes` field for coordinators only. The invitation email itself names the coordinator, the team, the invited name when provided, and the coordinator's optional message; without a message it uses the standard invitation text. Its link is the same single-use 15-minute access link, so the plain login email never changes.
4. Removal immediately revokes team access from existing sessions and releases the person's team assignments and notices. The last active coordinator cannot be removed or demoted.

### Tasks

Coordination can select an invited email as a task's responsable. The task is reserved **pendiente de confirmación** until that person redeems the invitation, when it is assigned to them and appears on their board with an in-app notice. The coordinator's board distinguishes pending from assigned in rows, cards and detail; integrantes never receive pending email addresses. Editing the responsable replaces or clears the reservation, so redeeming the earlier invitation cannot claim that task. The invitation itself can still grant team membership.

Each task belongs to one team and can have one responsible member of that team, with `estado` (`pendiente`, `en curso`, `en revision`, `completada`, `cancelada`) and `prioridad` (`baja`, `media`, `alta`). The server validates every write. A coordinator can create a task (with an active member, or without a responsable to assign later), edit any task from the same dialog (pencil **Editar**), change any task's status from the team-view detail (**Actualizar el estado**), and delete a task in **any status**; deletion is a hard delete, the task's notices go with it through the `0003_avisos.sql` cascade, and the assignee — if any, and not the actor — receives a deletion email with no task link. Assigning to another person creates an in-app notice and, when mail is configured, an email; self-assignment does not send a notice. A coordinator edit that keeps the responsible member and changes the task's content (title, description, priority or due date) writes an `edicion` notice and sends the assignee its own edit email; a status-only change or an edit that changes nothing sends no notice and no email. Changing the responsible member follows the reassignment flow instead. Concurrent edits are resolved by the last write. Notice titles and assignment, edit and deletion emails address the task by its title, never by its `TSK-…` id; the id stays only as stored metadata.

### Endpoints

| Endpoint | Behaviour |
| --- | --- |
| `POST /api/acceso/solicitar` | Body `{ "email": "…" }`; pass `"crear": true` to request a link without an invitation. Each mode returns a generic **202** for valid emails, even when no email is sent. |
| `POST /api/acceso/confirmar` | Body `{ "token": "…" }`. Redeems the link once and sets the session cookie. An invalid, expired, already used or revoked link gets **401** and no cookie. |
| `POST /api/acceso/salir` | Revokes the presented session and expires the cookie. |
| `GET /api/equipos` | The teams of the signed-in member only (an empty list is valid). **401** without a valid session. |
| `POST /api/equipos` | Creates a team for the verified member with body `{ "nombre": "…", "nombreVisible": "…" }`. Both names must have 1–100 characters. Returns **201** with the new team. |
| `GET /api/equipos/:equipo` | One team of the member. **401** without a session, **404** for a team the member does not belong to. |
| `GET /api/equipos/:equipo/integrantes` | Active members of that team (`id`, `nombre`, `rol`) for any member; coordinators also get `pendientes` (`email`, `nombre`, `rol`, `creado`), the invitations awaiting confirmation. **401** without a session, **404** outside the member's teams. |
| `POST /api/equipos/:equipo/integrantes` | Coordination only. Body `{ "email": "…", "rol": "integrante" }` or `"coordinador"`, plus an optional `nombre` (becomes the invitee's initial display name) and an optional `mensaje` (up to 1000 characters, for the invitation email). Returns **202** for a pending invitation; **409** if already a member, **503** if email is not configured. |
| `PATCH /api/equipos/:equipo/integrantes` | Coordination only. Body `{ "id": "…", "rol": "…" }` changes an active roster member's role. |
| `DELETE /api/equipos/:equipo/integrantes` | Coordination only. Body `{ "id": "…" }` removes the membership, not the account. Demoting or removing the last coordinator returns **409**. |
| `GET /api/equipos/:equipo/tareas` | The tasks of that team, for any member. |
| `POST /api/equipos/:equipo/tareas` | Creates a task. Coordination only; the responsible member must belong to the same team. |
| `PATCH /api/equipos/:equipo/tareas/:tarea` | Updates a task. Coordination may change any field; a member may only change the `estado` of a task assigned to them. Reassigning to somebody else writes an in-app notice and sends them an email in the background; any other coordinator edit of somebody else's task that changes its content (title, description, priority or due date) writes an `edicion` notice and its own edit email, while status-only and no-op edits write nothing. |
| `DELETE /api/equipos/:equipo/tareas/:tarea` | Coordination only, in any status. Hard-deletes the task; its notices are removed by cascade. **404** for a task of another team, **403** for a non-coordinator. |
| `GET /api/avisos` | The signed-in member's own **unseen** notices, newest first; opening one deletes it. **401** without a session. |
| `POST /api/avisos/:aviso/leido` | Legacy compatibility: marks one of the member's own notices as read, which also removes it from the listing. **404** for another member's notice. |
| `DELETE /api/avisos/:aviso` | Removes one of the member's own notices. **404** for another member's notice or a missing one. |

### Security decisions

- Links and sessions use 32 random bytes from Web Crypto; only SHA-256 hashes are stored. A link lasts 15 minutes, a session 7 days.
- The link travels in the URL fragment (`/acceso#token=…`), which is never sent to the server. The page removes it from the address bar before any request and requires a button press, so link previewers never consume it.
- The session cookie is host-only `__Host-board_session` with `Secure; HttpOnly; SameSite=Strict; Path=/`.
- Every request checks the origin against `APP_ORIGIN`; host and forwarded headers are never trusted.
- Issuance is a guarded `UPSERT` with a 60-second cooldown per recipient that survives redemption.
- Redemption is one ordered D1 transaction: the challenge is consumed, any pending invitations for the verified email become memberships, and the session is created together. A link works exactly once even when two requests arrive together. It relies on `.meta.changes`, not on `RETURNING`.
- Every response is `Cache-Control: no-store`, the errors are in Spanish and no token, link or provider detail is ever logged or returned.
- Assignment and edit emails run in `waitUntil` and never block saving the task. If the sender is not configured, the task and the in-app notice are still saved. The notice email only carries the team, the task title and a link to the board.

**Before a real release:** add per-IP and edge abuse controls (the recipient cooldown alone is not enough), verify the sending domain and real Pages behaviour, define operator procedures for provisioning, revocation and retention, and schedule cleanup of expired sessions and challenges.

## Browser verification handoff

Useful selectors:

- Board page (`/tablero`): `body[data-layout="desktop"][data-view="team"]` or `body[data-layout="mobile"][data-view="my"]`; heading `#page-title`.
- Landing page (`/`): `a.btn.primary[href="./acceso"]`, the `.steps` list, and `aside video` (paused with controls under `prefers-reduced-motion`).
- Navigation: `#nav-my`, `#nav-team`, `#nav-inbox`; active button `[aria-current="page"]`.
- Desktop: `#tasks tbody tr` (six in team view) — clicking anywhere on a row (`tr[data-task]`) opens its detail; `#toggle-OPS-043`, `#detail-title`. Your own task in the team view shows a **Ver en mis tareas** link (`[data-open-my]`); a signed-in coordinator also sees `[data-edit]` pencil controls, the `[data-delete]` **Eliminar** control and the **Actualizar el estado** select on every team-view detail.
- Mobile: `.task-card` (two in My tasks, six in team view) — tapping the card opens its detail; `#toggle-OPS-041[aria-expanded]`, `#detail-OPS-041`. The **Ver en mis tareas** link also works from expanded team cards, and a tap inside an expanded detail never closes it.
- Update: `#toggle-OPS-041`, `#status-OPS-041`, `form[data-update="OPS-041"] .apply-status`, `#feedback[role="status"]`.
- Creation and edit: `#new-task` in the coordinator's Team view, `#create-task-dialog[open]`, `#create-member` (no longer required: the empty value saves without a responsable), `#create-save`; the pencil `[data-edit]` reopens the same dialog preloaded; `#create-member option[value="invitar-nuevo-integrante"]` opens `#task-invite-dialog` with `#task-invite-name`, `#task-invite-email`, `#task-invite-role`, `#task-invite-message` and `#task-invite-save`. Pending invitees are selectable as **pendiente de confirmación**; the invited person is selected after a successful invitation.
- Delete: in the coordinator's Team view, a `[data-delete]` **Eliminar** control appears on every task detail, whatever its status; it confirms, sends the DELETE, removes the row and reports through `#feedback`. It never appears for an integrante.
- Notice: `#notice-link`, `#inbox-view`, `[data-notice-open]`; opening a notice deletes it and selects its task. In demo mode the inbox keeps the sample notice; signed in, it lists the member's unseen notices only.
- Access page: `#request-form`, `#email`, `#request-submit`, `#start-submit`, `#token-panel`, `#confirm-button`, `#session-panel`, `#team-list a`, `#create-team-form`, `#sign-out`, `#feedback`. After confirming access, `#session-title` receives script focus: the ring must stay keyboard-only (`:focus-visible`), so verify manually that a mouse-only flow shows no ring on **Elegí tu equipo** and that Tab navigation still rings.
- Live teams: `#team-trigger`, `#switch-options [aria-current="true"]`, `#profile-role`, `#open-roster`, `#roster-dialog`, `#invite-form`.
- Session change: sign in to another account in a second tab in the same browser context, then return to the older board. `#session-change` appears, focus moves to `#session-change-title`, and the link returns to `/acceso`.

Check actual HTTP rendering at desktop and mobile widths (including 850/851), keyboard/focus behavior, live feedback, Spanish copy, long text and zoom reflow, absence of horizontal page overflow, and reload reset.
