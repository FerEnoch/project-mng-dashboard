# Team task board

A dependency-free, Spanish-language team board prototype plus a real email-link access service for Cloudflare Pages Functions and D1. The runnable app lives in `public/`; approved design artifacts remain separate in `design/`. **The board at `/` is still a fixture demo; the access service already enforces team membership on the server.**

## Local preview

From the repository root, run:

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory public
```

Open `http://127.0.0.1:4173/` in a browser. Stop the preview with Ctrl+C. No installation or build is needed. Serve over HTTP rather than opening the HTML file directly, because the app uses ES modules. This static preview does **not** run the access API.

For the access flow, run the local harness instead:

```sh
node tools/dev-server.mjs
```

It serves the same static files and the real Pages Functions on `http://127.0.0.1:8788/`, backed by Node's built-in SQLite instead of D1. Emails are not sent: the sign-in link that would have been emailed is printed in the terminal. It seeds a fictional member (`valentina.ruiz@ejemplo.com`) with two teams.

## Demo flows

- Above 850 CSS pixels, the initial view is **Tablero del equipo**: six fixture tasks in a grid and a persistent detail pane. Paula's task is initially selected, with an explanation of its read-only state.
- At 850 pixels or below, the initial view is **Mis tareas**: two assignments in cards with expandable details. Bottom navigation opens the full team board or sample inbox.
- Select one of Valentina's tasks, choose a status and apply the sample change. The same in-memory task source supplies the cards, table and detail pane.
- Open **Avisos**, or follow the new-assignment banner in **Mis tareas**, then select **Abrir tu tarea**. This opens `OPS-042` in My tasks.
- Resizing changes the presentation while retaining the active view, task selection and current changes. Reloading chooses the initial view for the new viewport and restores the fixtures.

All user-facing text, accessible labels, sample content and formatted dates use Spanish; dates use `es-AR` and a fixed UTC timezone. Names, tasks and the October 2026 dates are fictional examples, not live information.

## Architecture and limits

- `public/board-state.mjs`: fixture data, Spanish labels, date formatting and the public model controls (`createBoard`, `navigate`, `selectTask`, `updateStatus`, `openAssignment`, snapshots and visible tasks). It is DOM-independent and is the seam for a future API-backed data source.
- `public/board.mjs`: rendering, responsive layout selection, focus handling and user interaction.
- `public/board.css`: responsive styling, visible focus, reduced-motion support and touch-sized controls.
- `public/index.html`: semantic app shell and a visible demo disclaimer.
- `public/acceso.html` and `public/acceso.mjs`: the invitation sign-in page.
- `public/board-api.mjs`: the API-backed data source, with the same surface as the fixture model.
- `functions/`: Pages Functions for the access service (`/api/*`).
- `migrations/0001_access.sql`: teams, invited members, memberships, login challenges and sessions.
- `migrations/0002_tareas.sql`: tasks, with one team and one responsible member each.
- `tools/`: local development harness and the SQLite adapter that also backs the tests.

Changes to the demo board exist only in the current page's memory and reset on reload. Other members' status updates are rejected by the local model, and snapshots are defensive copies. **This is fixture-level UX, not real authorization.** When the visitor has no session the board stays in demo mode; with a session it reads and writes the signed-in member's team through the API. There is still no interface to create tasks, no coordination screen beyond the API, and no live notification: the in-app inbox says so explicitly. Nothing is deployed and no provider account is verified.

## Deterministic checks

Node.js with native ES modules, `node:test` and `structuredClone` is required. No test dependencies are installed.

```sh
node --test tests/board.test.mjs
node --check public/board.mjs && node --check public/board-state.mjs && node --test tests/board.test.mjs
```

The five board tests cover Spanish document/navigation, initial breakpoint behavior, team visibility versus assignment filtering, accepted/rejected status changes with unchanged rejected state, and notice targeting. They exercise the exported model and inspect the document; they do not replace browser verification.

The access and task tests need Node.js v25 with built-in `node:sqlite` (experimental) and no network access:

```sh
node --test tests/access.test.mjs
node --test tests/tareas.test.mjs
node --test tests/avisos.test.mjs
node --test tests/*.test.mjs && node --check public/acceso.mjs && git diff --check
```

They call the Pages handlers with `Request`/`Response`, run the real migrations and parameterized SQL against the in-memory SQLite adapter (ordered transactional batches) and mock outbound `fetch`. The access tests cover neutral responses for known and unknown addresses, origin rejection, link delivery without exposing the token, the resend cooldown, single-use redemption including a parallel attempt, expiry, cookie flags, membership isolation, membership revocation and logout. The task tests cover team-scoped reads, coordinator-only creation, rejection of a responsible member from another team, status updates limited to assigned tasks, rejection of other fields for members, reassignment by coordination, invalid values and tasks that belong to another team. The notice tests cover the notice and email on assignment, the notice on reassignment, per-member inbox isolation, marking as read and the anonymous case. This does not emulate the full Cloudflare runtime, real email delivery or browser cookie enforcement.

## Access service (invitation by email link)

### Configuration

Cloudflare Pages serves `public/` as the static output; `functions/` at the repository root provides the API. `public/_routes.json` routes only `/api/*` to Functions, so `/acceso` stays a static page.

| Binding / variable | Purpose |
| --- | --- |
| `DB` | D1 database with `migrations/0001_access.sql`, `migrations/0002_tareas.sql` and `migrations/0003_avisos.sql` applied, in order. |
| `APP_ORIGIN` | Exact canonical origin of the deployment, without a trailing slash. Requests from any other origin are rejected. |
| `MAIL_FROM` | Configured sender, for example `Tablero <acceso@example.com>`. |
| `RESEND_API_KEY` | Secret for the mail provider. Never commit it. |

Local development applies the migration and runs Pages with the `DB` binding:

```sh
npx wrangler d1 execute DB --local --file=migrations/0001_access.sql
npx wrangler pages dev --d1 DB --local-protocol https
```

`wrangler.tomlc` carries the binding and the placeholder database id. No Wrangler executable was available in this environment, so no Pages runtime check was performed here.

### Invited members

There is no public sign-up and no admin endpoint. An operator registers members and their teams with SQL, for example:

```sql
INSERT INTO teams (id, name, created_at) VALUES ('eq-operaciones', 'Operaciones de clientes', '2026-10-01T09:00:00.000Z');
INSERT INTO users (id, email_normalized, display_name, active, created_at)
VALUES ('usr-valentina', 'valentina.ruiz@ejemplo.com', 'Valentina Ruiz', 1, '2026-10-01T09:00:00.000Z');
INSERT INTO memberships (user_id, team_id, role, created_at)
VALUES ('usr-valentina', 'eq-operaciones', 'coordinador', '2026-10-01T09:00:00.000Z');
```

Roles are `coordinador` or `integrante`; membership is many-to-many. Removing a membership row revokes access to that team immediately, including for existing sessions. A member without any team membership cannot request a link.

### Tasks

Each task belongs to one team and has one responsible member of that team, with `estado` (`pendiente`, `en curso`, `en revision`, `completada`, `cancelada`) and `prioridad` (`baja`, `media`, `alta`). The board reads and writes them through the API; the client never decides what a member may change. There is no interface to create or reassign tasks yet, and concurrent edits are resolved by the last write.

### Endpoints

| Endpoint | Behaviour |
| --- | --- |
| `POST /api/acceso/solicitar` | Body `{ "email": "…" }`. Known, unknown and throttled addresses get the same **202** and the same generic message, so the endpoint cannot be used to find out who belongs to a team. |
| `POST /api/acceso/confirmar` | Body `{ "token": "…" }`. Redeems the link once and sets the session cookie. An invalid, expired, already used or revoked link gets **401** and no cookie. |
| `POST /api/acceso/salir` | Revokes the presented session and expires the cookie. |
| `GET /api/equipos` | The teams of the signed-in member only. **401** without a valid session. |
| `GET /api/equipos/:equipo` | One team of the member. **401** without a session, **404** for a team the member does not belong to. |
| `GET /api/equipos/:equipo/tareas` | The tasks of that team, for any member. |
| `POST /api/equipos/:equipo/tareas` | Creates a task. Coordination only; the responsible member must belong to the same team. |
| `PATCH /api/equipos/:equipo/tareas/:tarea` | Updates a task. Coordination may change any field; a member may only change the `estado` of a task assigned to them. Reassigning to somebody else writes an in-app notice and sends them an email in the background. |
| `GET /api/avisos` | The signed-in member's own notices, newest first. **401** without a session. |
| `POST /api/avisos/:aviso/leido` | Marks one of the member's own notices as read. **404** for another member's notice. |

### Security decisions

- Links and sessions use 32 random bytes from Web Crypto; only SHA-256 hashes are stored. A link lasts 15 minutes, a session 7 days.
- The link travels in the URL fragment (`/acceso#token=…`), which is never sent to the server. The page removes it from the address bar before any request and requires a button press, so link previewers never consume it.
- The session cookie is host-only `__Host-board_session` with `Secure; HttpOnly; SameSite=Strict; Path=/`.
- Every request checks the origin against `APP_ORIGIN`; host and forwarded headers are never trusted.
- Issuance is a guarded `UPSERT` with a 60-second cooldown per recipient that survives redemption.
- Redemption is one ordered D1 transaction: the challenge is consumed and the session is created together, so a link works exactly once even when two requests arrive together. It relies on `.meta.changes`, not on `RETURNING`.
- Every response is `Cache-Control: no-store`, the errors are in Spanish and no token, link or provider detail is ever logged or returned.
- Assignment emails run in `waitUntil` and never block saving the task. If the sender is not configured, the task and the in-app notice are still saved. The notice email only carries the team, the task title and a link to the board.

**Before a real release:** add per-IP and edge abuse controls (the recipient cooldown alone is not enough), verify the sending domain and real Pages behaviour, define operator procedures for provisioning, revocation and retention, and schedule cleanup of expired sessions and challenges.

## Browser verification handoff

Useful selectors:

- Landing: `body[data-layout="desktop"][data-view="team"]` or `body[data-layout="mobile"][data-view="my"]`; heading `#page-title`.
- Navigation: `#nav-my`, `#nav-team`, `#nav-inbox`; active button `[aria-current="page"]`.
- Desktop: `#tasks tbody tr` (six in team view); `#toggle-OPS-043`, `#detail [data-read-only]`, `#detail-title`.
- Mobile: `.task-card` (two in My tasks, six in team view); `#toggle-OPS-041[aria-expanded]`, `#detail-OPS-041`.
- Update: `#toggle-OPS-041`, `#status-OPS-041`, `form[data-update="OPS-041"] .apply-status`, `#feedback[role="status"]`.
- Notice: `#notice-link`, `#inbox-view`, `[data-notice-open]`; opening a notice marks it read and selects its task. In demo mode the inbox keeps the sample notice; signed in, it lists the member's real notices.
- Access page: `#request-form`, `#email`, `#request-submit`, `#token-panel`, `#confirm-button`, `#session-panel`, `#team-list li`, `#sign-out`, `#feedback`.

Check actual HTTP rendering at desktop and mobile widths (including 850/851), keyboard/focus behavior, live feedback, Spanish copy, long text and zoom reflow, absence of horizontal page overflow, and reload reset.
