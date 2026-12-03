import { BREAKPOINT, createBoard, formatDate, navigation, statuses } from './board-state.mjs';
import { createApiBoard, createSessionGuard, loadSession, selectSessionTeam, rememberSessionTeam, roleLabel, PRIORIDADES } from './board-api.mjs';

const mobile = window.matchMedia(`(max-width: ${BREAKPOINT}px)`);
const $ = id => document.getElementById(id);
const escape = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);

const session = await loadSession().catch(() => null);
const locationParams = new URLSearchParams(window.location.search);
const initialTeam = session && selectSessionTeam(session, locationParams.get('equipo'));
const sessionGuard = initialTeam && createSessionGuard(session.id, showSessionChange);
const loadTeam = equipo => createApiBoard(window.innerWidth, { equipo, member: { id: session.id, name: session.nombre }, sessionGuard });

function saveTeam(teamId) {
  rememberSessionTeam(session, teamId);
  const url = new URL(window.location.href);
  url.searchParams.set('equipo', teamId);
  window.history.replaceState(window.history.state, '', url);
}

let board;
if (initialTeam) {
  board = await loadTeam(initialTeam);
  if (locationParams.get('vista') === 'mis-tareas') board.navigate('my');
  saveTeam(initialTeam.id);
} else {
  if (session) window.location.replace('./acceso?crear=1');
  board = createBoard(window.innerWidth);
}
const demo = !board.isLive;
const newTaskButton = $('new-task');
const createDialog = $('create-task-dialog');
const createForm = $('create-task-form');
const createFields = $('create-task-fields');
const memberSelect = $('create-member');
const createSave = $('create-save');
const createCancel = $('create-cancel');
const teamSwitch = $('team-switch');
const teamTrigger = $('team-trigger');
const rosterDialog = $('roster-dialog');
const rosterList = $('roster-list');
const inviteForm = $('invite-form');
let taskDraft = null;
let switchingTeam = false;
let rosterBusy = false;
let inviteBusy = false;
// S4: the detail panel's exit animation and the mobile expand tracking.
let detailCloseTimer = 0;
let lastRenderedSelection = null;

// S4: the value of the "Invitar un nuevo integrante" option in the
// responsable selector. It never reaches the API as an assignee id.
const INVITE_OPTION = 'invitar-nuevo-integrante';
const taskInviteDialog = $('task-invite-dialog');
const taskInviteForm = $('task-invite-form');

$('create-priority').replaceChildren(...Object.entries(PRIORIDADES).map(([value, label]) => new Option(label, value, value === 'media')));

const roleBadge = role => `<span class="role-badge" data-role="${escape(role)}">${roleLabel(role)}</span>`;

const initialsOf = name => String(name || '').split(/\s+/).filter(Boolean).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase();
const teamInitials = name => initialsOf(name) || '··';
const TASKS_ICON = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="M5.5 7.5h5M5.5 10h3"/></svg>';
const MEMBERS_ICON = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="5.5" r="2.5"/><path d="M1.5 13.5c0-2.5 2-4 4.5-4s4.5 1.5 4.5 4"/><circle cx="11.5" cy="6" r="2"/><path d="M11.8 9.6c1.9.2 3.2 1.3 3.2 2.9"/></svg>';
const PENCIL_ICON = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.2 2.7a1.6 1.6 0 0 1 2.3 2.3L5.5 13l-3 .7.7-3 8-8z"/></svg>';
const TRASH_ICON = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 4.5h11"/><path d="M6 4.5V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.5"/><path d="M4.2 4.5l.6 8a1.5 1.5 0 0 0 1.5 1.4h3.4a1.5 1.5 0 0 0 1.5-1.4l.6-8"/><path d="M6.7 7.5v3.6M9.3 7.5v3.6"/></svg>';
// Subtle per-status colors (S5): one class per task status, AA-readable.
const STATUS_CLASS = { 'Por hacer': 'todo', 'En curso': 'progress', 'En revisión': 'review', 'Hecha': 'done', 'Cancelada': 'cancelled' };

async function fillTeamTaskCounts(teamIds) {
  const counts = await Promise.all(teamIds.map(async id => {
    try {
      const response = await fetch(`/api/equipos/${encodeURIComponent(id)}/tareas`, { credentials: 'same-origin' });
      if (!response.ok) return null;
      const payload = await response.json().catch(() => ({}));
      return Array.isArray(payload.tareas) ? payload.tareas.length : null;
    } catch {
      return null;
    }
  }));
  const options = $('switch-options');
  teamIds.forEach((id, index) => {
    const stat = options.querySelector(`[data-count-for="${CSS.escape(id)}"]`);
    if (!stat) return;
    const total = counts[index];
    if (total === null) {
      stat.title = 'No se pudieron cargar las tareas.';
      return;
    }
    stat.title = total === 1 ? '1 tarea en este equipo' : `${total} tareas en este equipo`;
    stat.lastElementChild.textContent = String(total);
  });
}

function applySessionChrome() {
  if (demo) return;
  const { team, me } = board.snapshot();
  $('sample-workspace').hidden = $('sample-team-context').hidden = true;
  document.querySelector('.sample').hidden = true;
  const name = me.name || 'Integrante';
  const initials = initialsOf(name);
  $('scope').textContent = team.name;
  $('profile-name').textContent = name;
  $('profile-avatar').textContent = initials;
  $('menu-avatar').textContent = initials;
  $('menu-name').textContent = name;
  $('menu-context').textContent = `${roleLabel(team.role)} · ${team.name}`;
  $('board-note').innerHTML = '<strong>Datos reales de tu equipo.</strong> Solo los integrantes de tu equipo pueden ver las tareas asignadas.';
  const currentId = team.id;
  $('switch-options').innerHTML = session.equipos.map(item => {
    const current = item.id === currentId;
    return `<li class="menu-team"${current ? ' data-current="true"' : ''}>`
      + `<button class="menu-team-main" type="button" data-team="${escape(item.id)}"${current ? ' aria-current="true"' : ''}>`
      + `<span class="menu-team-cover" aria-hidden="true">${escape(teamInitials(item.nombre))}</span>`
      + `<span class="menu-team-name">${escape(item.nombre)}${current ? '<span class="menu-now">Actual</span>' : ''}</span></button>`
      + `<div class="menu-team-sub"><span class="menu-team-role">${escape(roleLabel(item.rol))}</span>`
      + `<span class="menu-team-stat" data-count-for="${escape(item.id)}" title="Cargando tareas…">${TASKS_ICON}<span>–</span></span>`
      + `<button class="menu-team-members" type="button" data-members="${escape(item.id)}" aria-label="Ver integrantes de ${escape(item.nombre)}" title="Ver integrantes">${MEMBERS_ICON}</button></div></li>`;
  }).join('');
  teamSwitch.hidden = false;
  void fillTeamTaskCounts(session.equipos.map(team => team.id));
}

teamSwitch.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !teamSwitch.open) return;
  event.preventDefault();
  teamSwitch.open = false;
  teamTrigger.focus();
});
document.addEventListener('click', event => {
  if (teamSwitch.open && !teamSwitch.contains(event.target)) teamSwitch.open = false;
});

$('sign-out-board').addEventListener('click', async () => {
  teamSwitch.open = false;
  try {
    await fetch('/api/acceso/salir', { method: 'POST', credentials: 'same-origin' });
  } catch {
    // Igual se sale: sin sesión el tablero vuelve a la demo.
  }
  window.location.href = './acceso';
});

const settingsDialog = $('settings-dialog');
const settingsForm = $('settings-form');
const settingsName = $('settings-name');
const settingsStatus = $('settings-status');
const settingsSave = $('settings-save');
let settingsBusy = false;

function settingsFeedback(message, error = false) {
  settingsStatus.textContent = message;
  settingsStatus.dataset.state = error ? 'error' : '';
}

function openSettings() {
  if (demo || !board?.isLive) return;
  teamSwitch.open = false;
  settingsName.value = session.nombre || board.snapshot().me.name || '';
  settingsFeedback('');
  settingsSave.disabled = false;
  settingsDialog.showModal();
  settingsName.focus();
  settingsName.select();
}

$('open-settings')?.addEventListener('click', openSettings);

$('settings-cancel')?.addEventListener('click', () => {
  if (settingsBusy) return;
  settingsDialog.close();
  $('open-settings')?.focus();
});

settingsDialog?.addEventListener('cancel', (event) => {
  if (settingsBusy) event.preventDefault();
});

settingsForm?.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (settingsBusy || !board?.isLive) return;
  const nombreVisible = settingsName.value;
  settingsBusy = true;
  settingsSave.disabled = true;
  settingsFeedback('Guardando…');
  let result;
  try {
    result = await board.updateProfile(nombreVisible);
  } catch {
    result = { ok: false, message: 'No pudimos guardar el cambio. Probá de nuevo.' };
  } finally {
    settingsBusy = false;
    settingsSave.disabled = false;
  }
  if (sessionGuard?.changed || result.sessionChanged) {
    settingsDialog.close();
    return;
  }
  if (!result.ok) {
    settingsFeedback(result.message, true);
    settingsName.focus();
    return;
  }
  session.nombre = result.nombre;
  // S1: the name is saved; reload tasks and notices so every row shows the
  // new name without waiting for a page reload.
  let reloaded = true;
  try {
    await board.refresh();
  } catch {
    reloaded = false;
  }
  settingsDialog.close();
  applySessionChrome();
  render();
  const feedback = $('feedback');
  feedback.dataset.state = 'saved';
  feedback.textContent = reloaded
    ? `Tu nombre visible ahora es ${result.nombre}.`
    : `Tu nombre visible ahora es ${result.nombre}. Recargá la página para ver el tablero actualizado.`;
  $('open-settings')?.focus();
});

async function switchToTeam(teamId) {
  const equipo = session?.equipos.find(team => team.id === teamId);
  if (!equipo || switchingTeam || taskDraft?.saving || equipo.id === board.snapshot().team.id) return false;
  dismissCreateTask(false);
  switchingTeam = newTaskButton.disabled = true;
  teamSwitch.setAttribute('aria-busy', 'true');
  const feedback = $('feedback');
  feedback.textContent = '';
  try {
    const next = await loadTeam(equipo);
    if (sessionGuard.changed) return false;
    next.navigate(board.snapshot().view);
    board = next;
    saveTeam(equipo.id);
    applySessionChrome();
  } catch {
    if (!sessionGuard.changed) {
      feedback.dataset.state = 'error';
      feedback.textContent = 'No pudimos cargar el equipo. Probá de nuevo.';
    }
    return false;
  } finally {
    switchingTeam = false;
    teamSwitch.removeAttribute('aria-busy');
    render();
  }
  return true;
}

async function openTeamRoster(teamId) {
  if (switchingTeam || rosterDialog.open) return;
  teamSwitch.open = false;
  teamTrigger.focus();
  if (teamId !== board.snapshot().team.id) {
    const switched = await switchToTeam(teamId);
    if (!switched || sessionGuard.changed) return;
  }
  openRoster();
}

function openRoster() {
  $('roster-team').textContent = board.snapshot().team.name;
  rosterList.replaceChildren();
  inviteForm.hidden = true;
  inviteForm.reset();
  rosterFeedback('Cargando integrantes…');
  rosterDialog.showModal();
  showRoster().then(
    () => rosterFeedback(''),
    error => rosterFeedback(error?.message || 'No pudimos cargar los integrantes.', true)
  );
}

$('switch-options').addEventListener('click', event => {
  const membersButton = event.target.closest('[data-members]');
  if (membersButton) {
    void openTeamRoster(membersButton.dataset.members);
    return;
  }
  const teamButton = event.target.closest('[data-team]');
  if (!teamButton) return;
  teamSwitch.open = false;
  teamTrigger.focus();
  void switchToTeam(teamButton.dataset.team);
});

function rosterFeedback(message, error = false) {
  $('roster-status').textContent = message;
  $('roster-status').dataset.state = error ? 'error' : '';
}

async function showRoster() {
  const currentBoard = board;
  const result = await currentBoard.loadMembers();
  if (!result.ok) throw new Error(result.message);
  if (!rosterDialog.open || board !== currentBoard) return;
  const editable = currentBoard.canCreateTasks;
  // P4: pending invitees appear to coordination as "pendiente de
  // confirmación" below the members; they join when they redeem their link.
  rosterList.innerHTML = result.members.map(({ id, nombre, rol }) => `<li>
    <div class="roster-person"><strong>${escape(nombre)}</strong>${roleBadge(rol)}</div>
    ${editable ? `<form class="roster-controls" data-member="${escape(id)}" data-name="${escape(nombre)}">
      <label class="sr-only" for="role-${escape(id)}">Rol de ${escape(nombre)}</label>
      <select id="role-${escape(id)}" name="rol">${['integrante', 'coordinador'].map(role => `<option value="${role}"${role === rol ? ' selected' : ''}>${roleLabel(role)}</option>`).join('')}</select>
      <button type="submit">Guardar rol</button><button type="button" data-remove aria-label="Quitar a ${escape(nombre)}">Quitar</button>
    </form>` : ''}
  </li>`).join('')
    + (result.pendientes ?? []).map(({ nombre, email, rol }) => `<li>
      <div class="roster-person"><strong>${escape(nombre || email)}</strong><span>${roleBadge(rol)}<span class="pending-badge">Pendiente de confirmación</span></span></div>
      <p class="small">Se suma al equipo cuando confirma su enlace de acceso.</p>
    </li>`).join('');
  inviteForm.hidden = !editable;
}

rosterDialog.addEventListener('cancel', event => {
  if (rosterBusy) event.preventDefault();
});

async function saveRoster(action, { success, self = false, refresh = false, reloadBoard = false, focusAfter } = {}) {
  if (rosterBusy || !board.canCreateTasks) return;
  rosterBusy = true;
  const controls = [...rosterDialog.querySelectorAll('fieldset, button, select')];
  controls.forEach(control => { control.disabled = true; });
  rosterFeedback('Guardando…');
  try {
    const result = await action();
    if (sessionGuard?.changed) return;
    if (!result.ok) {
      rosterFeedback(result.message, true);
      return;
    }
    if (self) {
      window.location.reload();
      return;
    }
    rosterFeedback(result.message ?? success);
    if (refresh) {
      try { await showRoster(); }
      catch { rosterFeedback(`${success} Cerrá y volvé a abrir la lista para actualizarla.`, true); }
    }
    // S1: a removal releases their tasks server-side; reload the live model
    // so the grid behind this dialog shows them as Sin asignar.
    if (reloadBoard) {
      try {
        await board.refresh();
        render();
      } catch {
        rosterFeedback(`${success} No pudimos actualizar el tablero. Recargá la página para ver los cambios.`, true);
      }
    }
  } catch {
    rosterFeedback('No pudimos guardar el cambio. Probá de nuevo.', true);
  } finally {
    rosterBusy = false;
    controls.forEach(control => { control.disabled = false; });
    (focusAfter?.() ?? $('roster-close')).focus();
  }
}

inviteForm.addEventListener('submit', event => {
  event.preventDefault();
  const fields = Object.fromEntries(new FormData(inviteForm));
  // S9: the optional mensaje rides along exactly like in the nueva-tarea
  // modal; the server trims it and adds it to the invitation email.
  void saveRoster(async () => {
    const result = await board.inviteMember({ email: fields.email, rol: fields.rol, mensaje: fields.mensaje });
    if (result.ok) inviteForm.reset();
    return result;
  }, { focusAfter: () => $('invite-email') });
});

rosterList.addEventListener('submit', event => {
  const form = event.target.closest('[data-member]');
  if (!form) return;
  event.preventDefault();
  const id = form.dataset.member;
  const rol = form.elements.rol.value;
  void saveRoster(() => board.changeMemberRole({ id, rol }), {
    success: 'Rol actualizado.', self: id === session.id, refresh: true, focusAfter: () => $(`role-${id}`)
  });
});

rosterList.addEventListener('click', event => {
  const button = event.target.closest('[data-remove]');
  if (!button || rosterBusy) return;
  const { member: id, name } = button.closest('[data-member]').dataset;
  if (!window.confirm(`¿Quitar a ${name} de este equipo? Sus tareas quedarán sin responsable.`)) return;
  void saveRoster(() => board.removeMember(id), { success: 'Integrante eliminado.', self: id === session.id, refresh: true, reloadBoard: true });
});
const badge = task => `<span class="status ${STATUS_CLASS[task.status] ?? ''}">${escape(task.status)}</span>`;
const priorityBadge = task => `<span class="priority-badge" data-priority="${escape(task.priority)}">${escape(task.priority)}</span>`;
const isOwn = task => task.ownerId === board.snapshot().me.id;
const assignmentBadge = task => {
  if (!board.canCreateTasks || board.snapshot().view !== 'team') return '';
  const state = task.assignmentState ?? (task.ownerId ? 'asignada' : null);
  return state ? `<span class="assignment-badge">${state === 'asignada' ? 'Asignada' : 'Pendiente de confirmación'}</span>` : '';
};
const owner = task => `${escape(task.owner)}${isOwn(task) ? ' <span class="you">Vos</span>' : ''}${assignmentBadge(task)}`;
const due = task => task.due
  ? `<time datetime="${escape(task.due)}">${escape(formatDate(task.due))}</time>`
  : '<span class="small">Sin fecha</span>';
const focus = id => $(id)?.focus();

function showSessionChange() {
  for (const id of ['team-switch', 'board-navigation', 'board-heading', 'board-view', 'inbox-view', 'board-note']) {
    $(id).hidden = true;
  }
  $('feedback').textContent = '';
  taskDraft = null;
  if (createDialog.open) createDialog.close();
  if (rosterDialog.open) rosterDialog.close();
  if (typeof settingsDialog !== 'undefined' && settingsDialog?.open) settingsDialog.close();
  $('session-change').hidden = false;
  focus('session-change-title');
}

function detailContent(task, { inline = false, teamView = false } = {}) {
  const owned = isOwn(task);
  const facts = !inline
    ? `<dl class="facts"><dt>Responsable</dt><dd class="person"><span class="avatar" aria-hidden="true">${escape(task.initials)}</span><span>${owner(task)}</span></dd><dt>Estado</dt><dd>${badge(task)}</dd><dt>Prioridad</dt><dd>${priorityBadge(task)}</dd><dt>Vencimiento</dt><dd>${due(task)}</dd></dl>`
    : teamView ? `<p class="small team-task-due">Responsable: ${owner(task)} · Vencimiento: ${due(task)}</p>` : '';
  const editControl = teamView && board.canCreateTasks
    ? `<button class="edit-task" type="button" data-edit="${escape(task.id)}" aria-label="Editar la tarea: ${escape(task.title)}">${PENCIL_ICON}<span>Editar</span></button>`
    : '';
  // Coordination clears any task off the team backlog (D1). The click asks
  // for confirmation before the DELETE; the server re-checks role and team.
  const deleteControl = teamView && board.canCreateTasks
    ? `<button class="delete-task" type="button" data-delete="${escape(task.id)}" aria-label="Eliminar del tablero la tarea: ${escape(task.title)}">${TRASH_ICON}<span>Eliminar</span></button>`
    : '';
  // S3/P1: coordination can change a task's status from the team detail,
  // with the same visual guard as Nueva tarea and the delete control. An
  // assignee keeps their own control in Mis tareas.
  const coordinatorControl = teamView && board.canCreateTasks
    ? `<form data-update="${task.id}">
        <label for="status-${task.id}">Actualizar el estado</label>
        <select class="status-select" id="status-${task.id}" name="status">${statuses.map(status => `<option${task.status === status ? ' selected' : ''}>${escape(status)}</option>`).join('')}</select>
        <button class="primary apply-status" type="submit">Aplicar cambio</button>
      </form>`
    : '';
  const myTaskLink = owned && teamView
    ? `<button class="my-task-link" type="button" data-open-my="${escape(task.id)}">Ver en mis tareas<span aria-hidden="true">→</span></button>`
    : '';
  const ownControl = owned && !teamView
    ? `<form data-update="${task.id}">
        <label for="status-${task.id}">Actualizar tu estado</label>
        <select class="status-select" id="status-${task.id}" name="status">${statuses.map(status => `<option${task.status === status ? ' selected' : ''}>${escape(status)}</option>`).join('')}</select>
        <button class="primary apply-status" type="submit">${demo ? 'Aplicar cambio de ejemplo' : 'Aplicar cambio'}</button>
      </form>`
    : '';
  const permission = teamView ? `${coordinatorControl}${myTaskLink}` : ownControl;
  return `${editControl}${deleteControl}<p class="description">${escape(task.description)}</p>${facts}${permission}${demo ? '<p class="local-note">Demo local: los cambios se reinician al recargar.</p>' : ''}`;
}

function renderTable(tasks, selectedId, teamView) {
  // S3: coordination gets the same edit and delete controls on each team
  // row, with the same guard as the detail card; the click delegation acts
  // on them before the row toggle.
  const actions = teamView && board.canCreateTasks;
  const controls = task => actions ? `<td class="row-actions"><button class="edit-task" type="button" data-edit="${escape(task.id)}" aria-label="Editar la tarea: ${escape(task.title)}">${PENCIL_ICON}<span>Editar</span></button><button class="delete-task" type="button" data-delete="${escape(task.id)}" aria-label="Eliminar del tablero la tarea: ${escape(task.title)}">${TRASH_ICON}<span>Eliminar</span></button></td>` : '';
  return `<div class="scroll" tabindex="0" role="region" aria-label="${teamView ? 'Tabla de tareas del equipo' : 'Tabla de mis tareas'}"><table${teamView ? ' class="team-task-table"' : ''}>
    <thead><tr><th scope="col">Tarea</th><th scope="col">Estado</th><th scope="col">Prioridad</th>${teamView ? '<th scope="col">Responsable</th>' : ''}<th scope="col">Vencimiento</th>${actions ? '<th scope="col" class="row-actions">Acciones</th>' : ''}</tr></thead>
    <tbody>${tasks.map(task => `<tr data-task-id="${task.id}" data-task="${task.id}" class="${task.id === selectedId ? 'selected' : ''}">
      <td><button class="task" type="button" id="toggle-${task.id}" data-task="${task.id}" aria-pressed="${task.id === selectedId}" aria-controls="detail">${escape(task.title)}<span class="task-id">${task.id}</span></button></td>
      <td>${badge(task)}</td><td>${priorityBadge(task)}</td>${teamView ? `<td class="owner">${owner(task)}</td>` : ''}<td class="due">${due(task)}</td>${controls(task)}
    </tr>`).join('')}</tbody></table></div>`;
}

function renderCards(tasks, selectedId, teamView, freshId = null) {
  return tasks.map(task => {
    const expanded = task.id === selectedId;
    const action = expanded ? 'Cerrar detalle' : teamView ? 'Ver detalle' : 'Ver y actualizar';
    const title = escape(task.title);
    const toggle = `type="button" id="toggle-${task.id}" data-task="${task.id}" aria-expanded="${expanded}" aria-controls="detail-${task.id}" aria-label="${action}: ${title}"`;
    const icon = `<span aria-hidden="true">${expanded ? '×' : '+'}</span>`;
    const summary = teamView
      ? `<button class="team-task-summary" ${toggle} aria-describedby="owner-${task.id} badges-${task.id}">
          <span><strong class="team-task-name" id="heading-${task.id}">${title}</strong><span class="team-task-owner" id="owner-${task.id}">${owner(task)}</span></span>
          <span class="team-task-badges" id="badges-${task.id}">${badge(task)}${priorityBadge(task)}</span>${icon}
        </button>`
      : `<div class="card-body"><div class="card-top"><span class="task-id">${task.id}</span>${badge(task)}</div>
          <h3 id="heading-${task.id}" class="keyboard-focus-ring" tabindex="-1">${title}</h3>
          <dl class="task-meta"><div><dt>Responsable</dt><dd>${owner(task)}</dd></div><div><dt>Vencimiento</dt><dd>${due(task)}</dd></div><div><dt>Prioridad</dt><dd>${priorityBadge(task)}</dd></div></dl>
        </div>
        <button class="view-task" ${toggle}><span>${action}</span>${icon}</button>`;
    return `<article class="task-card${teamView ? ' team-task-card' : ''}" data-task-id="${task.id}" data-task="${task.id}">${summary}
      <div class="expanded${expanded && task.id === freshId ? ' expanding' : ''}" id="detail-${task.id}" role="region" aria-labelledby="heading-${task.id}"${expanded ? '' : ' hidden'}>${expanded ? detailContent(task, { inline: true, teamView }) : ''}</div>
    </article>`;
  }).join('');
}

function renderInbox(state) {
  if (!demo) {
    const notices = state.notices ?? [];
    if (!notices.length) {
      $('inbox-view').innerHTML = `<article class="inbox-card">
        <p class="eyebrow">Avisos</p>
        <h2>Todavía no tenés avisos.</h2>
        <p>Cuando te asignen o editen una tarea, vas a ver el aviso acá y también te llega un email.</p>
        <p class="local-note">Los avisos son reales: se guardan en el servidor y sólo los ves vos.</p>
      </article>`;
      return;
    }
    const unread = notices.filter((notice) => !notice.leido).length;
    $('inbox-view').innerHTML = `<article class="inbox-card">
      <p class="eyebrow">Tus avisos</p>
      <h2>${unread === 1 ? 'Tenés 1 aviso sin leer.' : `Tenés ${unread} avisos sin leer.`}</h2>
      <div class="notice-list">
        ${notices.map((notice) => `<div class="notice-item">
          <div>
            <strong>${escape(notice.titulo)}</strong>
            <p class="small">${escape(notice.cuerpo)}</p>
          </div>
          <button type="button" data-notice-open="${escape(notice.id)}">Abrir tarea</button>
        </div>`).join('')}
      </div>
      <p class="local-note">Cada aviso desaparece en cuanto lo abrís: la bandeja sólo conserva lo que todavía no viste.</p>
    </article>`;
    return;
  }
  if (!state.notice) {
    $('inbox-view').innerHTML = `<article class="inbox-card">
      <p class="eyebrow">Avisos</p>
      <h2>Todavía no tenés avisos.</h2>
      <p>Cuando te asignen una tarea, vas a ver el aviso acá y también te llega un email.</p>
      <p class="local-note">Las notificaciones en vivo todavía no están activadas.</p>
    </article>`;
    return;
  }
  const task = state.tasks.find(task => task.id === state.notice.taskId);
  $('inbox-view').innerHTML = `<article class="inbox-card">
    <p class="eyebrow">Asignación de ejemplo · ${escape(formatDate(state.notice.date))}</p>
    <h2>Una tarea tiene tu nombre.</h2>
    <p>${escape(state.notice.assignedBy)} te asignó una tarea en ${escape(state.team.name)}.</p>
    <h3>${escape(task.title)}</h3><p>${escape(task.description)}</p>
    <p class="inbox-meta">Vence el ${escape(formatDate(task.due))} · Prioridad ${escape(task.priority.toLowerCase())}</p>
    <button type="button" class="primary" id="open-assignment">Abrir tu tarea</button>
    <p class="local-note">Un aviso de ejemplo. No hay mensajes en vivo ni se envió ninguna notificación.</p>
  </article>`;
}

function render() {
  if (sessionGuard?.changed) return;
  const state = board.snapshot();
  const inbox = state.view === 'inbox';
  const teamView = state.view === 'team';
  document.body.dataset.view = state.view;
  document.body.dataset.layout = mobile.matches ? 'mobile' : 'desktop';
  $('page-title').textContent = navigation[state.view];
  $('eyebrow').textContent = state.view === 'team' ? `${state.team.name} · Tu equipo` : `${state.me.name} · ${inbox ? 'Avisos de asignación' : 'Tus asignaciones'}`;
  $('subtitle').textContent = {
    team: 'Consultá las tareas y sus responsables. Actualizá tus estados desde Mis tareas.',
    my: 'Revisá tus asignaciones y actualizá su estado.',
    inbox: 'Un próximo paso claro cuando llega una tarea.'
  }[state.view];
  for (const button of document.querySelectorAll('.navigation [data-view]')) {
    if (button.dataset.view === state.view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  $('board-view').hidden = inbox;
  $('inbox-view').hidden = !inbox;
  newTaskButton.hidden = !teamView || !board.canCreateTasks;
  newTaskButton.disabled = switchingTeam;
  // S12: a subtle badge on the Avisos entry counts what the member has not
  // seen yet; the inbox view itself keeps announcing its own totals.
  const pending = demo ? (state.notice ? 1 : 0) : (state.notices ?? []).filter(notice => !notice.leido).length;
  const inboxCount = $('nav-inbox-count');
  inboxCount.hidden = pending === 0;
  inboxCount.textContent = pending > 9 ? '9+' : String(pending);
  if (inbox) { renderInbox(state); return; }
  $('notice-link').hidden = state.view !== 'my' || !state.notice;
  if (!demo && state.notice) {
    $('notice-link').innerHTML = `<span><strong>Tenés una nueva asignación</strong><small>${escape(state.notice.cuerpo)}</small></span><span aria-hidden="true">↗</span>`;
  }
  $('list-title').textContent = state.view === 'my' ? 'Asignadas a vos' : 'Tareas del equipo';
  const tasks = board.visibleTasks();
  $('count').textContent = `${tasks.length} tareas · ${state.view === 'my' ? 'asignadas a vos' : 'equipo actual'}`;
  // S4: only a fresh mobile expansion animates; content updates inside an
  // open detail never replay the entrance.
  const freshExpandId = mobile.matches && state.selectedTaskId !== lastRenderedSelection ? state.selectedTaskId : null;
  lastRenderedSelection = state.selectedTaskId;
  $('tasks').innerHTML = tasks.length
    ? (mobile.matches ? renderCards(tasks, state.selectedTaskId, teamView, freshExpandId) : renderTable(tasks, state.selectedTaskId, teamView))
    : `<p class="empty">${teamView ? 'No hay tareas para mostrar en el tablero del equipo todavía.' : 'No hay tareas para mostrar en esta vista. Consultá el tablero del equipo.'}</p>`;
  const selected = board.selectedTask();
  const detail = $('detail');
  // S4: the desktop detail fades out before hiding, so the table widening
  // reads as one motion; a new selection cancels the pending close.
  if (mobile.matches || !selected) {
    if (!detail.hidden && !detail.classList.contains('closing')) {
      detail.classList.add('closing');
      clearTimeout(detailCloseTimer);
      detailCloseTimer = setTimeout(() => {
        detail.classList.remove('closing');
        detail.hidden = true;
        detail.innerHTML = '';
      }, 190);
    }
  } else {
    clearTimeout(detailCloseTimer);
    detail.classList.remove('closing');
    detail.hidden = false;
    // S13: the detail header names the task, never its raw id; a small
    // caption replaces the id eyebrow.
    detail.innerHTML = `<div class="detail-top"><span class="small">Detalle de la tarea</span>
      <div class="detail-actions"><button class="close-detail" type="button" data-task="${selected.id}" data-close-detail aria-label="Cerrar detalle"><span aria-hidden="true">×</span></button></div>
    </div><h2 id="detail-title" class="keyboard-focus-ring" tabindex="-1">${escape(selected.title)}</h2>${detailContent(selected, { teamView })}`;
  }
}

function createFeedback(message, error = false) {
  const status = $('create-task-status');
  status.dataset.state = error ? 'error' : '';
  status.textContent = message;
}

function dismissCreateTask(restoreFocus = true) {
  const draft = taskDraft;
  if (!draft || draft.saving) return;
  taskDraft = null;
  createDialog.close();
  if (restoreFocus) focus(draft.taskId ? (mobile.matches ? `toggle-${draft.taskId}` : 'detail-title') : 'new-task');
}

// One dialog for both flows: "Nueva tarea" and the coordinator's pencil
// edit. The edit variant preloads the task's own values and saves through the
// existing PATCH; the invite option in the responsable selector is the only
// invitation path (S4).
async function openTaskDialog(draft) {
  const state = board.snapshot();
  const editing = Boolean(draft.taskId);
  $('create-task-title').textContent = editing ? 'Editar tarea' : 'Nueva tarea';
  $('create-save').textContent = editing ? 'Guardar cambios' : 'Guardar tarea';
  createForm.reset();
  if (editing) {
    $('create-title').value = draft.task.title;
    $('create-description').value = draft.task.description;
    $('create-due').value = draft.task.due;
    const priority = Object.entries(PRIORIDADES).find(([, label]) => label === draft.task.priority)?.[0];
    if (priority) $('create-priority').value = priority;
  }
  memberSelect.replaceChildren(new Option('Cargando integrantes…', ''));
  memberSelect.disabled = createSave.disabled = true;
  $('create-task-team').textContent = state.team.name;
  createFeedback('Cargando integrantes…');
  createDialog.showModal();
  let result;
  try {
    result = await draft.board.loadMembers();
  } catch {
    result = { ok: false, message: 'No pudimos cargar los responsables. Cerrá el formulario y probá de nuevo.' };
  }
  // A canceled draft must not populate a later dialog.
  if (taskDraft !== draft) return;
  if (!result.ok) {
    createFeedback(result.message, true);
    return;
  }
  fillMemberOptions(result.members, result.pendientes ?? [], editing ? (draft.task.pendingEmail ?? draft.task.ownerId) : '');
  memberSelect.disabled = createSave.disabled = false;
  createFeedback('');
}

// The responsable selector doubles as the coordination hub (S4): members,
// then pending invitees (P4), then the invitation option. The empty value
// saves the task without a responsable.
function fillMemberOptions(members, pendientes, selectedId) {
  memberSelect.replaceChildren(new Option('Sin responsable por ahora', ''));
  memberSelect.append(...members.map(({ id, nombre }) => new Option(nombre, id)));
  for (const { nombre, email } of pendientes) {
    const pending = new Option(`${nombre || email} · pendiente de confirmación`, email);
    memberSelect.append(pending);
  }
  memberSelect.append(new Option('Invitar un nuevo integrante', INVITE_OPTION));
  if (selectedId) memberSelect.value = selectedId;
}

function openTaskInvite() {
  taskInviteForm.reset();
  const status = $('task-invite-status');
  status.dataset.state = '';
  status.textContent = '';
  taskInviteDialog.showModal();
  $('task-invite-email').focus();
}

memberSelect.addEventListener('change', () => {
  if (memberSelect.value !== INVITE_OPTION) return;
  openTaskInvite();
});

$('task-invite-cancel').addEventListener('click', () => {
  if (!inviteBusy) taskInviteDialog.close();
});

taskInviteDialog.addEventListener('cancel', (event) => {
  if (inviteBusy) event.preventDefault();
});

// Cancel or Esc never leaves the invitation action selected.
taskInviteDialog.addEventListener('close', () => {
  if (memberSelect.value === INVITE_OPTION) memberSelect.value = '';
});

taskInviteForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (inviteBusy || !board?.isLive) return;
  const fields = Object.fromEntries(new FormData(taskInviteForm));
  const controls = [...taskInviteForm.querySelectorAll('input, select, textarea, button')];
  inviteBusy = true;
  controls.forEach(control => { control.disabled = true; });
  const status = $('task-invite-status');
  status.dataset.state = '';
  status.textContent = 'Enviando la invitación…';
  let result;
  try {
    result = await board.inviteMember({ email: fields.email, rol: fields.rol, nombre: fields.nombre, mensaje: fields.mensaje });
  } catch {
    result = { ok: false, message: 'No pudimos enviar la invitación. Probá de nuevo.' };
  } finally {
    inviteBusy = false;
    controls.forEach(control => { control.disabled = false; });
  }
  if (sessionGuard?.changed) return;
  if (!result.ok) {
    status.dataset.state = 'error';
    status.textContent = result.message;
    $('task-invite-email').focus();
    return;
  }
  taskInviteDialog.close();
  memberSelect.value = '';
  createFeedback(`Enviamos la invitación a ${String(fields.email).trim()}. Cuando confirme, va a aparecer como integrante.`);
  // Refresh the selector so the new pending invitee is visible right away.
  const invitedEmail = String(fields.email).trim().normalize('NFC').toLowerCase();
  try {
    const refreshed = await board.loadMembers();
    if (refreshed.ok) fillMemberOptions(refreshed.members, refreshed.pendientes ?? [], invitedEmail);
  } catch {
    // Keep the invitation selectable even if refreshing the roster fails.
  }
  if (memberSelect.value !== invitedEmail) {
    memberSelect.append(new Option(`${fields.nombre || invitedEmail} · pendiente de confirmación`, invitedEmail));
    memberSelect.value = invitedEmail;
  }
});

newTaskButton.addEventListener('click', () => {
  const state = board.snapshot();
  if (state.view !== 'team' || !board.canCreateTasks || switchingTeam || taskDraft) return;
  taskDraft = { board, saving: false };
  void openTaskDialog(taskDraft);
});

function openEditTask(id) {
  const state = board.snapshot();
  if (state.view !== 'team' || !board.canCreateTasks || switchingTeam || taskDraft) return;
  const task = board.visibleTasks().find(item => item.id === id);
  if (!task) return;
  taskDraft = { board, saving: false, taskId: id, task };
  void openTaskDialog(taskDraft);
}

// The delete button only exists for coordination (D1: on any task, in any
// status); the board model re-checks that rule and the server enforces it
// again.
async function confirmDeleteTask(id) {
  if (!board.canCreateTasks || switchingTeam || taskDraft) return;
  const task = board.visibleTasks().find(item => item.id === id);
  if (!task) return;
  if (!window.confirm(`¿Eliminar del tablero la tarea «${task.title}»? Se borra para todo el equipo y no se puede deshacer.`)) return;
  const deletingBoard = board;
  let result;
  try {
    result = await deletingBoard.deleteTask(id);
  } catch {
    result = { ok: false, message: 'No pudimos eliminar la tarea. Probá de nuevo.' };
  }
  if (sessionGuard?.changed || board !== deletingBoard) return;
  render();
  if (result.ok) focus('page-title');
  else focus(mobile.matches ? `toggle-${id}` : 'detail-title');
  const feedback = $('feedback');
  feedback.dataset.state = result.ok ? 'saved' : 'error';
  feedback.textContent = result.message;
}

createCancel.addEventListener('click', () => dismissCreateTask());
createDialog.addEventListener('cancel', (event) => {
  event.preventDefault();
  dismissCreateTask();
});
createForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const draft = taskDraft;
  if (!draft || draft.board !== board || createSave.disabled) return;
  const fields = Object.fromEntries(new FormData(createForm));
  if (fields.responsable === INVITE_OPTION) fields.responsable = '';
  draft.saving = createFields.disabled = createSave.disabled = createCancel.disabled = true;
  createFeedback(draft.taskId ? 'Guardando los cambios…' : 'Guardando la tarea…');
  let result;
  try {
    if (draft.taskId) {
      result = await draft.board.editTask(draft.taskId, fields);
    } else {
      result = await draft.board.createTask(fields);
    }
  } catch {
    result = { ok: false, message: 'No pudimos guardar la tarea. Probá de nuevo.' };
  } finally {
    draft.saving = createFields.disabled = createSave.disabled = createCancel.disabled = false;
  }
  if (sessionGuard?.changed) return;
  if (!result.ok) {
    createFeedback(result.message, true);
    createSave.focus();
    return;
  }
  dismissCreateTask(false);
  if (draft.taskId) {
    render();
    focus(mobile.matches ? `toggle-${draft.taskId}` : 'detail-title');
  } else {
    board.selectTask(result.id);
    render();
    focus(`toggle-${result.id}`);
  }
  const feedback = $('feedback');
  feedback.dataset.state = 'saved';
  feedback.textContent = result.message;
});

for (const button of document.querySelectorAll('.navigation [data-view]')) {
  button.addEventListener('click', () => {
    board.navigate(button.dataset.view);
    $('feedback').textContent = '';
    render();
    focus('page-title');
  });
}
$('board-view').addEventListener('click', event => {
  const mine = event.target.closest('[data-open-my]');
  if (mine) {
    const id = mine.dataset.openMy;
    if (board.openMyTask(id)) {
      $('feedback').textContent = '';
      render();
      focus(mobile.matches ? `toggle-${id}` : 'detail-title');
    }
    return;
  }
  const pencil = event.target.closest('[data-edit]');
  if (pencil) {
    openEditTask(pencil.dataset.edit);
    return;
  }
  const trash = event.target.closest('[data-delete]');
  if (trash) {
    void confirmDeleteTask(trash.dataset.delete);
    return;
  }
  // A miss inside the actions cell never toggles the row behind it.
  if (event.target.closest('.row-actions')) return;
  const button = event.target.closest('[data-task]');
  if (!button) return;
  // A tap inside an open inline detail acts on the detail itself, never on the row.
  if (event.target.closest('.expanded')) return;
  const id = button.dataset.task;
  const closing = button.hasAttribute('data-close-detail') || (mobile.matches && board.snapshot().selectedTaskId === id);
  board.selectTask(closing ? null : id);
  $('feedback').textContent = '';
  render();
  focus(closing || mobile.matches ? `toggle-${id}` : 'detail-title');
});
$('board-view').addEventListener('submit', async event => {
  const form = event.target.closest('[data-update]');
  if (!form) return;
  event.preventDefault();
  const editingBoard = board;
  const id = form.dataset.update;
  const state = editingBoard.snapshot();
  // S3/P1: Mis tareas keeps the assignee control; the team view accepts the
  // coordinator's change from the coordination-only detail control.
  const coordinatorChange = state.view === 'team' && editingBoard.canCreateTasks;
  if (editingBoard.selectedTask()?.id !== id) return;
  if (!coordinatorChange && state.view !== 'my') return;

  const submit = form.querySelector('.apply-status');
  if (submit.disabled) return;
  submit.disabled = true;
  let result;
  try {
    result = await editingBoard.updateStatus(id, form.elements.status.value);
  } catch {
    result = { ok: false, message: 'No pudimos guardar el cambio. Probá de nuevo.' };
  } finally {
    submit.disabled = false;
  }
  if (sessionGuard?.changed || board !== editingBoard) return;

  const after = board.snapshot();
  const sameDetail = board.selectedTask()?.id === id
    && (after.view === 'my' || (after.view === 'team' && editingBoard.canCreateTasks));
  if (result.ok) {
    const closeDetail = after.view === 'my' && mobile.matches;
    if (closeDetail) board.selectTask(null);
    render();
    if (sameDetail) $(closeDetail ? `toggle-${id}` : `status-${id}`)?.focus({ preventScroll: !closeDetail });
  } else if (sameDetail) {
    focus(`status-${id}`);
  }
  const feedback = $('feedback');
  feedback.dataset.state = result.ok ? 'saved' : 'error';
  feedback.textContent = result.message;
});
$('notice-link').addEventListener('click', () => {
  board.navigate('inbox');
  $('feedback').textContent = '';
  render();
  focus('page-title');
});
$('inbox-view').addEventListener('click', async event => {
  const opener = event.target.closest('[data-notice-open]');
  if (opener) {
    await board.openNotice(opener.dataset.noticeOpen);
    $('feedback').textContent = '';
    render();
    focus('page-title');
    return;
  }
  if (!event.target.closest('#open-assignment')) return;
  board.openAssignment();
  $('feedback').textContent = '';
  render();
  focus(mobile.matches ? `heading-${board.snapshot().notice.taskId}` : 'detail-title');
});
mobile.addEventListener('change', () => {
  // Keep the current view and selection when rotating or resizing the viewport.
  const activeId = document.activeElement?.id;
  const wasInDetail = $('board-view').contains(document.activeElement);
  render();
  if (activeId && $(activeId)) focus(activeId);
  else if (wasInDetail) focus('page-title');
});
applySessionChrome();
render();
// S8: a light poll keeps the Avisos badge and the assignment banner fresh
// while the tab is visible; "online" here just means the page is open. No
// sockets and no Web Push: the email stays the async channel.
const NOTICE_POLL_MS = 30_000;
let noticePollBusy = false;
async function pollLiveNotices() {
  if (demo || noticePollBusy || sessionGuard?.changed) return;
  if (switchingTeam || taskDraft?.saving || rosterBusy) return;
  const current = board;
  const before = (current.snapshot().notices ?? []).map(notice => notice.id);
  noticePollBusy = true;
  try {
    await current.refreshNotices();
  } catch {
    // A failed poll is silent; the next cycle retries.
  } finally {
    noticePollBusy = false;
  }
  if (board !== current || sessionGuard?.changed) return;
  const notices = current.snapshot().notices ?? [];
  const afterIds = notices.map(notice => notice.id);
  if (afterIds.length === before.length && afterIds.every(id => before.includes(id))) return;
  const newUnseen = notices.filter(notice => !notice.leido && !before.includes(notice.id));
  // A new notice means the data changed behind the task list too: reload it
  // so the fresh assignment is already in Mis tareas, without waiting for a
  // page refresh.
  if (newUnseen.length) {
    try {
      await current.refresh();
    } catch {
      // The notice still shows; the tasks catch up on the next cycle.
    }
    if (board !== current || sessionGuard?.changed) return;
  }
  render();
  if (newUnseen.length) {
    const feedback = $('feedback');
    feedback.dataset.state = 'saved';
    feedback.textContent = newUnseen[0].titulo;
  }
}
if (sessionGuard) {
  const revalidateWhenVisible = () => {
    if (document.visibilityState === 'visible') {
      void sessionGuard.revalidate();
      void pollLiveNotices();
    }
  };
  window.addEventListener('focus', revalidateWhenVisible);
  document.addEventListener('visibilitychange', revalidateWhenVisible);
  setInterval(() => {
    if (document.visibilityState === 'visible') void pollLiveNotices();
  }, NOTICE_POLL_MS);
}
