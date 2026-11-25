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

$('create-priority').replaceChildren(...Object.entries(PRIORIDADES).map(([value, label]) => new Option(label, value, value === 'media')));

const roleBadge = role => `<span class="role-badge" data-role="${escape(role)}">${roleLabel(role)}</span>`;

function applySessionChrome() {
  if (demo) return;
  const { team, me } = board.snapshot();
  $('sample-workspace').hidden = $('sample-team-context').hidden = true;
  document.querySelector('.sample').hidden = true;
  $('workspace-team').textContent = $('scope').textContent = team.name;
  $('profile-name').textContent = me.name || 'Integrante';
  $('profile-avatar').textContent = me.name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase();
  $('profile-role').textContent = roleLabel(team.role);
  $('profile-role').dataset.role = team.role;
  $('board-note').innerHTML = '<strong>Datos reales de tu equipo.</strong> Las tareas y los cambios se guardan en el servidor y sólo los integrantes de tu equipo los ven.';
  $('switch-options').innerHTML = session.equipos.map(item => `<li><button type="button" class="team-option" data-team="${escape(item.id)}"${item.id === team.id ? ' aria-current="true"' : ''}><strong>${escape(item.nombre)}</strong>${roleBadge(item.rol)}</button></li>`).join('');
  teamSwitch.hidden = false;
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

$('switch-options').addEventListener('click', async event => {
  const equipo = session?.equipos.find(team => team.id === event.target.closest('[data-team]')?.dataset.team);
  if (!equipo || switchingTeam || taskDraft?.saving) return;
  teamSwitch.open = false;
  teamTrigger.focus();
  if (equipo.id === board.snapshot().team.id) return;
  dismissCreateTask(false);
  switchingTeam = newTaskButton.disabled = true;
  teamSwitch.setAttribute('aria-busy', 'true');
  const feedback = $('feedback');
  feedback.textContent = '';
  try {
    const next = await loadTeam(equipo);
    if (sessionGuard.changed) return;
    next.navigate(board.snapshot().view);
    board = next;
    saveTeam(equipo.id);
    applySessionChrome();
  } catch {
    if (!sessionGuard.changed) {
      feedback.dataset.state = 'error';
      feedback.textContent = 'No pudimos cargar el equipo. Probá de nuevo.';
    }
  } finally {
    switchingTeam = false;
    teamSwitch.removeAttribute('aria-busy');
    render();
  }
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
  rosterList.innerHTML = result.members.map(({ id, nombre, rol }) => `<li>
    <div class="roster-person"><strong>${escape(nombre)}</strong>${roleBadge(rol)}</div>
    ${editable ? `<form class="roster-controls" data-member="${escape(id)}" data-name="${escape(nombre)}">
      <label class="sr-only" for="role-${escape(id)}">Rol de ${escape(nombre)}</label>
      <select id="role-${escape(id)}" name="rol">${['integrante', 'coordinador'].map(role => `<option value="${role}"${role === rol ? ' selected' : ''}>${roleLabel(role)}</option>`).join('')}</select>
      <button type="submit">Guardar rol</button><button type="button" data-remove aria-label="Quitar a ${escape(nombre)}">Quitar</button>
    </form>` : ''}
  </li>`).join('');
  inviteForm.hidden = !editable;
}

$('open-roster').addEventListener('click', async () => {
  if (switchingTeam || rosterDialog.open) return;
  teamSwitch.open = false;
  teamTrigger.focus();
  $('roster-team').textContent = board.snapshot().team.name;
  rosterList.replaceChildren();
  inviteForm.hidden = true;
  inviteForm.reset();
  rosterFeedback('Cargando integrantes…');
  rosterDialog.showModal();
  try {
    await showRoster();
    rosterFeedback('');
  } catch (error) {
    rosterFeedback(error.message || 'No pudimos cargar los integrantes.', true);
  }
});

rosterDialog.addEventListener('cancel', event => {
  if (rosterBusy) event.preventDefault();
});

async function saveRoster(action, { success, self = false, refresh = false, focusAfter } = {}) {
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
  void saveRoster(async () => {
    const result = await board.inviteMember(fields);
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
  void saveRoster(() => board.removeMember(id), { success: 'Integrante eliminado.', self: id === session.id, refresh: true });
});
const badge = task => `<span class="status ${task.status === 'En curso' ? 'progress' : ''}">${escape(task.status)}</span>`;
const priorityBadge = task => `<span class="priority-badge" data-priority="${escape(task.priority)}">${escape(task.priority)}</span>`;
const isOwn = task => task.ownerId === board.snapshot().me.id;
const owner = task => `${escape(task.owner)}${isOwn(task) ? ' <span class="you">Vos</span>' : ''}`;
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
  $('session-change').hidden = false;
  focus('session-change-title');
}

function detailContent(task, { inline = false, teamView = false } = {}) {
  const owned = isOwn(task);
  const facts = !inline
    ? `<dl class="facts"><dt>Responsable</dt><dd class="person"><span class="avatar" aria-hidden="true">${escape(task.initials)}</span><span>${owner(task)}</span></dd><dt>Estado</dt><dd>${badge(task)}</dd><dt>Prioridad</dt><dd>${priorityBadge(task)}</dd><dt>Vencimiento</dt><dd>${due(task)}</dd></dl>`
    : teamView ? `<p class="small team-task-due">Vencimiento: ${due(task)}</p>` : '';
  const permission = owned && !teamView
    ? `<form data-update="${task.id}">
        <div class="notice owned"><strong>Esta tarea está a tu cargo</strong><p>Podés actualizar su estado${demo ? ' en esta demo' : ''}.</p></div>
        <label for="status-${task.id}">Actualizar tu estado</label>
        <select class="status-select" id="status-${task.id}" name="status">${statuses.map(status => `<option${task.status === status ? ' selected' : ''}>${escape(status)}</option>`).join('')}</select>
        <button class="primary apply-status" type="submit">${demo ? 'Aplicar cambio de ejemplo' : 'Aplicar cambio'}</button>
      </form>`
    : `<div class="notice" data-read-only><strong>Visible para vos · Solo lectura</strong><p>${owned
        ? 'Para cambiar el estado de esta tarea, andá a Mis tareas.'
        : `Esta tarea está asignada a ${escape(task.owner)}. Sólo la persona responsable puede cambiar su estado desde Mis tareas.`}</p></div>`;
  return `<p class="description">${escape(task.description)}</p>${facts}${permission}${demo ? '<p class="local-note">Demo local: los cambios se reinician al recargar.</p>' : ''}`;
}

function renderTable(tasks, selectedId, teamView) {
  return `<div class="scroll" tabindex="0" role="region" aria-label="${teamView ? 'Tabla de tareas del equipo' : 'Tabla de mis tareas'}"><table${teamView ? ' class="team-task-table"' : ''}>
    <thead><tr><th scope="col">Tarea</th><th scope="col">Estado</th><th scope="col">Prioridad</th>${teamView ? '<th scope="col">Responsable</th>' : ''}<th scope="col">Vencimiento</th></tr></thead>
    <tbody>${tasks.map(task => `<tr data-task-id="${task.id}" class="${task.id === selectedId ? 'selected' : ''}">
      <td><button class="task" type="button" id="toggle-${task.id}" data-task="${task.id}" aria-pressed="${task.id === selectedId}" aria-controls="detail">${escape(task.title)}<span class="task-id">${task.id}</span></button></td>
      <td>${badge(task)}</td><td>${priorityBadge(task)}</td>${teamView ? `<td class="owner">${owner(task)}</td>` : ''}<td class="due">${due(task)}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

function renderCards(tasks, selectedId, teamView) {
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
    return `<article class="task-card${teamView ? ' team-task-card' : ''}" data-task-id="${task.id}">${summary}
      <div class="expanded" id="detail-${task.id}" role="region" aria-labelledby="heading-${task.id}"${expanded ? '' : ' hidden'}>${expanded ? detailContent(task, { inline: true, teamView }) : ''}</div>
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
        <p>Cuando te asignen una tarea, vas a ver el aviso acá y también te llega un email.</p>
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
      <p class="local-note">Cada aviso corresponde a una asignación de tu coordinación.</p>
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
    <p class="inbox-meta">${task.id} · Vence el ${escape(formatDate(task.due))} · Prioridad ${escape(task.priority.toLowerCase())}</p>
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
  if (inbox) { renderInbox(state); return; }
  $('notice-link').hidden = state.view !== 'my' || !state.notice;
  if (!demo && state.notice) {
    $('notice-link').innerHTML = `<span><strong>Tenés una nueva asignación</strong><small>${escape(state.notice.cuerpo)}</small></span><span aria-hidden="true">↗</span>`;
  }
  $('list-title').textContent = state.view === 'my' ? 'Asignadas a vos' : 'Tareas del equipo';
  const tasks = board.visibleTasks();
  $('count').textContent = `${tasks.length} tareas · ${state.view === 'my' ? 'asignadas a vos' : 'equipo actual'}`;
  $('tasks').innerHTML = tasks.length
    ? (mobile.matches ? renderCards(tasks, state.selectedTaskId, teamView) : renderTable(tasks, state.selectedTaskId, teamView))
    : '<p class="empty">No hay tareas para mostrar en esta vista. Consultá el tablero del equipo.</p>';
  const selected = board.selectedTask();
  const detail = $('detail');
  detail.hidden = mobile.matches || !selected;
  detail.innerHTML = detail.hidden ? '' : `<div class="detail-top"><span class="eyebrow">${selected.id}</span>
    <div class="detail-actions"><span class="small">Detalle de la tarea</span><button class="close-detail" type="button" data-task="${selected.id}" data-close-detail aria-label="Cerrar detalle"><span aria-hidden="true">×</span></button></div>
  </div><h2 id="detail-title" class="keyboard-focus-ring" tabindex="-1">${escape(selected.title)}</h2>${detailContent(selected, { teamView })}`;
}

function createFeedback(message, error = false) {
  const status = $('create-task-status');
  status.dataset.state = error ? 'error' : '';
  status.textContent = message;
}

function dismissCreateTask(restoreFocus = true) {
  if (!taskDraft || taskDraft.saving) return;
  taskDraft = null;
  createDialog.close();
  if (restoreFocus) focus('new-task');
}

newTaskButton.addEventListener('click', async () => {
  const state = board.snapshot();
  if (state.view !== 'team' || !board.canCreateTasks || switchingTeam || taskDraft) return;
  const draft = taskDraft = { board, saving: false };
  createForm.reset();
  memberSelect.replaceChildren(new Option('Elegí un integrante', ''));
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
  if (!result.ok || !result.members.length) {
    createFeedback(result.message ?? 'No hay integrantes disponibles para asignar.', true);
    return;
  }
  memberSelect.append(...result.members.map(({ id, nombre }) => new Option(nombre, id)));
  memberSelect.disabled = createSave.disabled = false;
  createFeedback('');
});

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
  draft.saving = createFields.disabled = createSave.disabled = createCancel.disabled = true;
  createFeedback('Guardando la tarea…');
  let result;
  try {
    result = await draft.board.createTask(fields);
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
  board.selectTask(result.id);
  render();
  focus(`toggle-${result.id}`);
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
  const button = event.target.closest('[data-task]');
  if (!button) return;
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
  if (editingBoard.snapshot().view !== 'my' || editingBoard.selectedTask()?.id !== id) return;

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

  const stillEditing = board.snapshot().view === 'my' && board.selectedTask()?.id === id;
  if (result.ok) {
    const closeDetail = stillEditing && mobile.matches;
    if (closeDetail) board.selectTask(null);
    render();
    if (stillEditing) $(closeDetail ? `toggle-${id}` : `status-${id}`)?.focus({ preventScroll: !closeDetail });
  } else if (stillEditing) {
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
if (sessionGuard) {
  const revalidateWhenVisible = () => {
    if (document.visibilityState === 'visible') void sessionGuard.revalidate();
  };
  window.addEventListener('focus', revalidateWhenVisible);
  document.addEventListener('visibilitychange', revalidateWhenVisible);
}
