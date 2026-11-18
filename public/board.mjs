import { BREAKPOINT, createBoard, formatDate, navigation, statuses } from './board-state.mjs';
import { createApiBoard, loadSession } from './board-api.mjs';

const mobile = window.matchMedia(`(max-width: ${BREAKPOINT}px)`);
const $ = id => document.getElementById(id);
const escape = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);

let session = null;
try {
  session = await loadSession();
} catch {
  session = null;
}
let board;
if (session) {
  const equipo = session.equipos[0];
  board = await createApiBoard(window.innerWidth, { equipo, member: { id: session.id, name: session.nombre } });
} else {
  board = createBoard(window.innerWidth);
}
const demo = !board.isLive;

function applySessionChrome() {
  if (demo) return;
  const state = board.snapshot();
  $('workspace-org').textContent = 'Tablero';
  $('workspace-team').textContent = state.team.name;
  $('profile-name').textContent = state.me.name || 'Integrante';
  $('profile-role').textContent = 'Integrante del equipo';
  $('board-note').innerHTML = '<strong>Datos reales de tu equipo.</strong> Las tareas y los cambios se guardan en el servidor y sólo los integrantes de tu equipo los ven.';
  const select = $('team-select');
  if (session && session.equipos.length > 1) {
    select.hidden = false;
    select.replaceChildren(...session.equipos.map((team) => {
      const option = document.createElement('option');
      option.value = team.id;
      option.textContent = team.nombre;
      option.selected = team.id === state.team.id;
      return option;
    }));
  } else {
    select.hidden = true;
  }
}

$('team-select').addEventListener('change', async (event) => {
  const equipo = session?.equipos.find((team) => team.id === event.target.value);
  if (!equipo) return;
  board = await createApiBoard(window.innerWidth, { equipo, member: { id: session.id, name: session.nombre } });
  $('feedback').textContent = '';
  applySessionChrome();
  render();
});
const badge = task => `<span class="status ${task.status === 'En curso' ? 'progress' : ''}">${escape(task.status)}</span>`;
const isOwn = task => task.ownerId === board.snapshot().me.id;
const owner = task => `${escape(task.owner)}${isOwn(task) ? ' <span class="you">Vos</span>' : ''}`;
const due = task => task.due
  ? `<time datetime="${escape(task.due)}">${escape(formatDate(task.due))}</time>`
  : '<span class="small">Sin fecha</span>';
const focus = id => $(id)?.focus();

function detailContent(task, inline = false) {
  const facts = inline
    ? `<p class="priority"><strong>Prioridad:</strong> ${escape(task.priority)}</p>`
    : `<dl class="facts"><dt>Responsable</dt><dd class="person"><span class="avatar" aria-hidden="true">${escape(task.initials)}</span><span>${owner(task)}</span></dd><dt>Estado</dt><dd>${badge(task)}</dd><dt>Prioridad</dt><dd>${escape(task.priority)}</dd><dt>Vencimiento</dt><dd>${due(task)}</dd></dl>`;
  const permission = isOwn(task)
    ? `<form data-update="${task.id}">
        <div class="notice owned"><strong>Esta tarea está a tu cargo</strong><p>Podés actualizar su estado${demo ? ' en esta demo' : ''}.</p></div>
        <label for="status-${task.id}">Actualizar tu estado</label>
        <select id="status-${task.id}" name="status">${statuses.map(status => `<option${task.status === status ? ' selected' : ''}>${escape(status)}</option>`).join('')}</select>
        <button class="primary apply-status" type="submit">${demo ? 'Aplicar cambio de ejemplo' : 'Aplicar cambio'}</button>
      </form>`
    : `<div class="notice" data-read-only><strong>Visible para vos · Solo lectura</strong><p>Esta tarea está asignada a ${escape(task.owner)}. Podés consultar todo el tablero de tu equipo, pero${demo ? ' en esta demo' : ''} solo podés actualizar ${demo ? 'tus tareas' : 'las tareas que tenés asignadas'}.</p></div>`;
  return `<p class="description">${escape(task.description)}</p>${facts}${permission}${demo ? '<p class="local-note">Demo local: los cambios se reinician al recargar.</p>' : ''}`;
}

function renderTable(tasks, selectedId) {
  return `<div class="scroll" tabindex="0" role="region" aria-label="Tabla de tareas del equipo"><table>
    <thead><tr><th scope="col">Tarea</th><th scope="col">Estado</th><th scope="col">Responsable</th><th scope="col">Vencimiento</th></tr></thead>
    <tbody>${tasks.map(task => `<tr data-task-id="${task.id}" class="${task.id === selectedId ? 'selected' : ''}">
      <td><button class="task" type="button" id="toggle-${task.id}" data-task="${task.id}" aria-pressed="${task.id === selectedId}" aria-controls="detail">${escape(task.title)}<span class="task-id">${task.id}</span></button></td>
      <td>${badge(task)}</td><td class="owner">${owner(task)}</td><td class="due">${due(task)}</td>
    </tr>`).join('')}</tbody></table></div>`;
}

function renderCards(tasks, selectedId) {
  return tasks.map(task => {
    const expanded = task.id === selectedId;
    const action = expanded ? 'Cerrar detalle' : isOwn(task) ? 'Ver y actualizar' : 'Ver tarea · Solo lectura';
    return `<article class="task-card" data-task-id="${task.id}">
      <div class="card-body"><div class="card-top"><span class="task-id">${task.id}</span>${badge(task)}</div>
        <h3 id="heading-${task.id}" tabindex="-1">${escape(task.title)}</h3>
        <dl class="task-meta"><div><dt>Responsable</dt><dd>${owner(task)}</dd></div><div><dt>Vencimiento</dt><dd>${due(task)}</dd></div></dl>
      </div>
      <button type="button" class="view-task" id="toggle-${task.id}" data-task="${task.id}" aria-expanded="${expanded}" aria-controls="detail-${task.id}" aria-label="${escape(action)}: ${escape(task.title)}"><span>${action}</span><span aria-hidden="true">${expanded ? '−' : '+'}</span></button>
      <div class="expanded" id="detail-${task.id}" role="region" aria-labelledby="heading-${task.id}"${expanded ? '' : ' hidden'}>${expanded ? detailContent(task, true) : ''}</div>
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
  const state = board.snapshot();
  const inbox = state.view === 'inbox';
  document.body.dataset.view = state.view;
  document.body.dataset.layout = mobile.matches ? 'mobile' : 'desktop';
  $('page-title').textContent = navigation[state.view];
  $('eyebrow').textContent = state.view === 'team' ? `${state.team.name} · Tu equipo` : `${state.me.name} · ${inbox ? 'Avisos de asignación' : 'Tus asignaciones'}`;
  $('subtitle').textContent = {
    team: 'Todo el equipo a la vista. Cada tarea, con su responsable.',
    my: 'Tus próximos pasos, sin distracciones.',
    inbox: 'Un próximo paso claro cuando llega una tarea.'
  }[state.view];
  for (const button of document.querySelectorAll('.navigation [data-view]')) {
    if (button.dataset.view === state.view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  $('board-view').hidden = inbox;
  $('inbox-view').hidden = !inbox;
  if (inbox) { renderInbox(state); return; }
  $('notice-link').hidden = state.view !== 'my' || !state.notice;
  if (!demo && state.notice) {
    $('notice-link').innerHTML = `<span><strong>Tenés una nueva asignación</strong><small>${escape(state.notice.cuerpo)}</small></span><span aria-hidden="true">↗</span>`;
  }
  $('list-title').textContent = state.view === 'my' ? 'Asignadas a vos' : 'Tareas del equipo';
  const tasks = board.visibleTasks();
  $('count').textContent = `${tasks.length} tareas · ${state.view === 'my' ? 'asignadas a vos' : 'equipo actual'}`;
  $('tasks').innerHTML = tasks.length
    ? (mobile.matches ? renderCards(tasks, state.selectedTaskId) : renderTable(tasks, state.selectedTaskId))
    : '<p class="empty">No hay tareas para mostrar en esta vista. Consultá el tablero del equipo.</p>';
  $('detail').hidden = mobile.matches;
  const selected = board.selectedTask();
  $('detail').innerHTML = mobile.matches ? '' : selected
    ? `<div class="detail-top"><span class="eyebrow">${selected.id}</span><span class="small">Detalle de la tarea</span></div><h2 id="detail-title" tabindex="-1">${escape(selected.title)}</h2>${detailContent(selected)}`
    : '<h2>El contexto, a un lado</h2><p class="description">Elegí una tarea para ver el detalle.</p>';
}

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
  const closing = mobile.matches && board.snapshot().selectedTaskId === id;
  board.selectTask(closing ? null : id);
  $('feedback').textContent = '';
  render();
  focus(mobile.matches ? `toggle-${id}` : 'detail-title');
});
$('board-view').addEventListener('submit', async event => {
  const form = event.target.closest('[data-update]');
  if (!form) return;
  event.preventDefault();
  const result = await board.updateStatus(form.dataset.update, form.elements.status.value);
  if (result.ok) render();
  $('feedback').textContent = result.message;
  focus(`status-${form.dataset.update}`);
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
