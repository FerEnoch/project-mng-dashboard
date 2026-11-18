import { BREAKPOINT, createBoard, formatDate, navigation, statuses } from './board-state.mjs';

const mobile = window.matchMedia(`(max-width: ${BREAKPOINT}px)`);
const board = createBoard(window.innerWidth);
const $ = id => document.getElementById(id);
const escape = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[character]);
const badge = task => `<span class="status ${task.status === 'En curso' ? 'progress' : ''}">${escape(task.status)}</span>`;
const isOwn = task => task.ownerId === board.snapshot().me.id;
const owner = task => `${escape(task.owner)}${isOwn(task) ? ' <span class="you">Vos</span>' : ''}`;
const due = task => `<time datetime="${escape(task.due)}">${escape(formatDate(task.due))}</time>`;
const focus = id => $(id)?.focus();

function detailContent(task, inline = false) {
  const facts = inline
    ? `<p class="priority"><strong>Prioridad:</strong> ${escape(task.priority)}</p>`
    : `<dl class="facts"><dt>Responsable</dt><dd class="person"><span class="avatar" aria-hidden="true">${escape(task.initials)}</span><span>${owner(task)}</span></dd><dt>Estado</dt><dd>${badge(task)}</dd><dt>Prioridad</dt><dd>${escape(task.priority)}</dd><dt>Vencimiento</dt><dd>${due(task)}</dd></dl>`;
  const permission = isOwn(task)
    ? `<form data-update="${task.id}">
        <div class="notice owned"><strong>Esta tarea está a tu cargo</strong><p>Podés actualizar su estado en esta demo.</p></div>
        <label for="status-${task.id}">Actualizar tu estado</label>
        <select id="status-${task.id}" name="status">${statuses.map(status => `<option${task.status === status ? ' selected' : ''}>${escape(status)}</option>`).join('')}</select>
        <button class="primary apply-status" type="submit">Aplicar cambio de ejemplo</button>
      </form>`
    : `<div class="notice" data-read-only><strong>Visible para vos · Solo lectura</strong><p>Esta tarea está asignada a ${escape(task.owner)}. Podés consultar todo el tablero de tu equipo, pero en esta demo solo podés actualizar tus tareas.</p></div>`;
  return `<p class="description">${escape(task.description)}</p>${facts}${permission}<p class="local-note">Demo local: los cambios se reinician al recargar.</p>`;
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
  $('eyebrow').textContent = state.view === 'team' ? 'Operaciones de clientes · Tu equipo' : `Valentina Ruiz · ${inbox ? 'Avisos de asignación' : 'Tus asignaciones'}`;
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
  $('notice-link').hidden = state.view !== 'my';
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
$('board-view').addEventListener('submit', event => {
  const form = event.target.closest('[data-update]');
  if (!form) return;
  event.preventDefault();
  const result = board.updateStatus(form.dataset.update, form.elements.status.value);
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
$('inbox-view').addEventListener('click', event => {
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
render();
