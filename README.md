# Team task board

A dependency-free, Spanish-language static frontend. The runnable app lives in `public/`; approved design artifacts remain separate in `design/`.

## Local preview

From the repository root, run:

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory public
```

Open `http://127.0.0.1:4173/` in a browser. Stop the preview with Ctrl+C. No installation or build is needed. Serve over HTTP rather than opening the HTML file directly, because the app uses ES modules.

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

Changes exist only in the current page's memory and reset on reload. Other members' status updates are rejected by the local model, and snapshots are defensive copies. **This is fixture-level UX, not real authorization or server-enforced team isolation.** There is no sign-in, backend, persistence, real data, task creation, coordination interface, delivery service or external asset. The sample notice does not send email or any other notification. `public/` is a future static hosting output, not a deployed service.

## Deterministic checks

Node.js with native ES modules, `node:test` and `structuredClone` is required. No test dependencies are installed.

```sh
node --test tests/board.test.mjs
node --check public/board.mjs && node --check public/board-state.mjs && node --test tests/board.test.mjs
```

The five focused tests cover Spanish document/navigation, initial breakpoint behavior, team visibility versus assignment filtering, accepted/rejected status changes with unchanged rejected state, and notice targeting. They exercise the exported model and inspect the document; they do not replace browser verification.

## Browser verification handoff

Useful selectors:

- Landing: `body[data-layout="desktop"][data-view="team"]` or `body[data-layout="mobile"][data-view="my"]`; heading `#page-title`.
- Navigation: `#nav-my`, `#nav-team`, `#nav-inbox`; active button `[aria-current="page"]`.
- Desktop: `#tasks tbody tr` (six in team view); `#toggle-OPS-043`, `#detail [data-read-only]`, `#detail-title`.
- Mobile: `.task-card` (two in My tasks, six in team view); `#toggle-OPS-041[aria-expanded]`, `#detail-OPS-041`.
- Update: `#toggle-OPS-041`, `#status-OPS-041`, `form[data-update="OPS-041"] .apply-status`, `#feedback[role="status"]`.
- Notice: `#notice-link`, `#inbox-view`, `#open-assignment`; target `#heading-OPS-042` on mobile or `#detail-title` on desktop, and selected task `#toggle-OPS-042`.

Check actual HTTP rendering at desktop and mobile widths (including 850/851), keyboard/focus behavior, live feedback, Spanish copy, long text and zoom reflow, absence of horizontal page overflow, and reload reset. The implementation worker does not start a server or claim browser/visual verification; the parent owns those checks.
