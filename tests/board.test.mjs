import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BREAKPOINT, createBoard, formatDate, navigation } from '../public/board-state.mjs';
import * as api from '../public/board-api.mjs';

test('pending assignment is distinguished from an assigned member in the board model', () => {
  const base = { id: 'TSK-1', titulo: 'Preparar', estado: 'pendiente', prioridad: 'media' };
  const pending = api.toTask({ ...base, responsablePendiente: { email: 'nueva@ejemplo.com', nombre: 'Nueva' } }, 'eq-1');
  assert.equal(pending.owner, 'Nueva');
  assert.equal(pending.pendingEmail, 'nueva@ejemplo.com');
  assert.equal(pending.assignmentState, 'pendiente de confirmación');
  const assigned = api.toTask({ ...base, responsable: { id: 'u1', nombre: 'Integrante' } }, 'eq-1');
  assert.equal(assigned.assignmentState, 'asignada');
});

test('coordinator assignment badges are wired into row, card and detail without exposing them to integrantes', async () => {
  const source = await readFile(new URL('../public/board.mjs', import.meta.url), 'utf8');
  assert.match(source, /if \(!board\.canCreateTasks \|\| board\.snapshot\(\)\.view !== 'team'\) return ''/);
  assert.match(source, /state === 'asignada' \? 'Asignada' : 'Pendiente de confirmación'/);
  assert.match(source, /const owner = task => .*assignmentBadge\(task\)/);
  assert.match(source, /<td class="owner">\$\{owner\(task\)\}<\/td>/);
  assert.match(source, /class="team-task-owner"[^>]*>\$\{owner\(task\)\}/);
  assert.match(source, /Responsable: \$\{owner\(task\)\}/);
  assert.match(source, /new Option\(`\$\{nombre \|\| email\} · pendiente de confirmación`, email\)/);
});

test('Spanish document, navigation and sample content', async () => {
  const html = await readFile(new URL('../public/tablero.html', import.meta.url), 'utf8');
  assert.match(html, /<html lang="es">/);
  assert.match(html, /type="module" src="\.\/board\.mjs"/);
  assert.deepEqual(navigation, { my: 'Mis tareas', team: 'Tablero del equipo', inbox: 'Avisos' });
  for (const [view, label] of Object.entries(navigation)) {
    assert.ok(html.includes(`data-view="${view}"`));
    assert.ok(html.includes(`>${label}</span>`));
  }
  assert.ok(html.includes('id="sign-out-board"'));
  assert.ok(html.includes('id="switch-options"'));
  assert.ok(html.includes('Cerrar sesión'));
  const board = createBoard(1440);
  assert.equal(board.snapshot().team.name, 'Operaciones de clientes');
  assert.equal(board.visibleTasks()[0].title, 'Finalizar la guía de bienvenida');
  assert.match(formatDate('2026-10-14'), /14.*oct.*2026/);
});

test('the landing page at / introduces the app with a single Lanzar app call to the board', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('Lanzar app'), 'the primary call to action launches the app');
  assert.ok(html.includes('src="./tablero-demo-corto.webm"'), 'the demo video is local');
});

test('team links resolve to the board, never to the landing', async () => {
  assert.equal(api.teamBoardUrl('eq-1'), './tablero?vista=mis-tareas&equipo=eq-1');
  const tablero = await readFile(new URL('../public/tablero.html', import.meta.url), 'utf8');
  assert.ok(tablero.includes('href="./acceso"'), './acceso keeps working from /tablero');
  assert.ok(!tablero.includes('✉ Acceso'), 'S14: the user menu no longer duplicates access');
});

test('the landing launches the app through access, not straight to the board', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.ok(html.includes('href="./acceso">Lanzar app'), 'Lanzar app goes to access first');
  assert.ok(!html.includes('href="./tablero">'), 'no link skips the access step');
});

test('landing fidelity: single CTA, neutral copy, local video, reduced-motion', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.equal(html.match(/<a[^>]*class="btn[^"]*"[^>]*>/g)?.length, 1, 'a single call to action');
  assert.ok(html.includes('Crea tu tablero de tareas, invita por email'), 'neutral approved copy');
  assert.ok(!html.match(/https?:\/\//), 'no external URLs');
  assert.match(html, /<video[^>]*autoplay[^>]*muted[^>]*>/, 'autoplay muted video');
  assert.match(html, /prefers-reduced-motion[\s\S]*pause\(\)/, 'reduced-motion pauses autoplay');
});

test('desktop starts on the team grid; mobile starts on My tasks at the breakpoint', () => {
  for (const width of [390, BREAKPOINT]) {
    const state = createBoard(width).snapshot();
    assert.equal(state.view, 'my');
    assert.equal(state.selectedTaskId, null);
  }
  for (const width of [BREAKPOINT + 1, 1440]) {
    const board = createBoard(width);
    const state = board.snapshot();
    assert.equal(state.view, 'team');
    assert.equal(state.selectedTaskId, 'OPS-043');
    assert.notEqual(board.selectedTask().ownerId, state.me.id);
  }
});

test('team board exposes nine team tasks, including new coworker assignments; My tasks filters to the two assignments', () => {
  const board = createBoard(1440);
  const initial = board.snapshot();
  assert.equal(board.visibleTasks().length, 9);
  assert.deepEqual(board.visibleTasks().slice(-3).map(({ id, ownerId }) => [id, ownerId]), [
    ['OPS-047', 'paula'], ['OPS-048', 'santiago'], ['OPS-049', 'julian']
  ]);
  assert.ok(board.visibleTasks().every(task => task.teamId === initial.team.id));
  board.navigate('my');
  assert.deepEqual(board.visibleTasks().map(task => task.id), ['OPS-041', 'OPS-042']);
  assert.ok(board.visibleTasks().every(task => task.ownerId === initial.me.id));
  board.navigate('team');
  assert.equal(board.visibleTasks().length, 9);
  assert.deepEqual(board.snapshot().tasks, initial.tasks);
});

test('status updates accept only an assigned task; rejected updates leave all state unchanged', () => {
  const board = createBoard(1440);
  const before = board.snapshot();
  assert.deepEqual(board.updateStatus('OPS-043', 'Hecha'), {
    ok: false, message: 'Solo podés actualizar las tareas que tenés asignadas.'
  });
  assert.deepEqual(board.snapshot(), before);
  assert.deepEqual(board.updateStatus('OPS-041', 'Desconocido'), {
    ok: false, message: 'Elegí un estado válido.'
  });
  assert.deepEqual(board.snapshot(), before);
  assert.deepEqual(board.updateStatus('OPS-999', 'Hecha'), {
    ok: false, message: 'No se encontró la tarea en este equipo.'
  });
  assert.deepEqual(board.snapshot(), before);
  assert.deepEqual(board.updateStatus('OPS-041', 'Hecha'), {
    ok: true, message: 'Estado actualizado en esta demo: Finalizar la guía de bienvenida · Hecha.'
  });
  const expected = structuredClone(before);
  expected.tasks.find(task => task.id === 'OPS-041').status = 'Hecha';
  assert.deepEqual(board.snapshot(), expected);
  // Public snapshots cannot bypass the fixture guard by mutating a returned record.
  const exposed = board.visibleTasks();
  exposed[2].ownerId = before.me.id;
  assert.equal(board.updateStatus('OPS-043', 'Hecha').ok, false);
  assert.deepEqual(board.snapshot(), expected);
});

test('live team choice persists per member, honours live URL choices and falls back only to a live team', () => {
  assert.equal(typeof api.selectSessionTeam, 'function', 'the board has a live team selector');
  assert.equal(typeof api.rememberSessionTeam, 'function', 'the board can remember a choice');
  const storage = new Map();
  const device = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  const ops = { id: 'eq-operaciones', nombre: 'Operaciones', rol: 'coordinador' };
  const rrhh = { id: 'eq-rrhh', nombre: 'Recursos humanos', rol: 'integrante' };
  const session = { id: 'usr-valentina', equipos: [ops, rrhh] };
  const pick = (user = session, query = null, store = device) => api.selectSessionTeam(user, query, store);
  assert.deepEqual(pick(), ops);
  api.rememberSessionTeam(session, rrhh.id, device);
  assert.deepEqual(pick(), rrhh);
  assert.deepEqual(pick({ ...session, id: 'usr-otra' }), ops);
  assert.deepEqual(pick(session, ops.id), ops);
  assert.deepEqual(pick(session, 'equipo-ajeno'), rrhh);
  api.rememberSessionTeam(session, 'equipo-ajeno', device);
  assert.deepEqual(pick(), rrhh, 'a rejected selection did not replace the remembered team');
  assert.deepEqual(pick({ ...session, equipos: [ops] }, rrhh.id), ops);
  assert.equal(pick({ ...session, equipos: [] }), null);
  const unavailable = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('denied'); } };
  assert.deepEqual(pick(session, null, unavailable), ops);
  assert.doesNotThrow(() => api.rememberSessionTeam(session, rrhh.id, unavailable));
});

const liveTeam = { id: 'eq-operaciones', nombre: 'Operaciones', rol: 'coordinador' };
const liveMember = { id: 'usr-valentina', name: 'Valentina Ruiz' };
const taskPath = `/api/equipos/${liveTeam.id}/tareas`;
const integrantesPath = `/api/equipos/${liveTeam.id}/integrantes`;
const creation = { titulo: 'Nueva tarea', responsable: liveMember.id };
const writeActions = {
  create: { run: board => board.createTask(creation), request: ['POST', taskPath, creation], denied: 'Sólo la coordinación puede crear tareas.' },
  update: { run: board => board.updateStatus('TSK-001', 'Hecha'), request: ['PATCH', `${taskPath}/TSK-001`, { estado: 'completada' }], denied: 'Sólo podés actualizar las tareas que tenés asignadas.' }
};
const changedSession = { ok: false, sessionChanged: true };

function liveApi(t) {
  const server = {
    memberId: liveMember.id,
    sessionStatus: 200,
    tasks: [{ id: 'TSK-001', titulo: 'Tarea propia', estado: 'pendiente', prioridad: 'media', responsable: { id: liveMember.id, nombre: liveMember.name } }],
    notices: [],
    requests: [],
    writes: [],
    denyWrite: null,
    denyNoticeDelete: false
  };
  t.mock.method(globalThis, 'fetch', async (path, { method = 'GET', body } = {}) => {
    server.requests.push([method, path]);
    if (path === '/api/equipos') return Response.json({ ok: true, id: server.memberId, equipos: [liveTeam] }, { status: server.sessionStatus });
    if (path === '/api/avisos') return Response.json({ ok: true, avisos: server.notices });
    if (method === 'DELETE' && path.startsWith('/api/avisos/')) {
      if (server.denyNoticeDelete) return Response.json({ ok: false, error: 'Aviso no encontrado.' }, { status: 404 });
      const id = decodeURIComponent(path.slice('/api/avisos/'.length));
      server.notices = server.notices.filter((notice) => notice.id !== id);
      return Response.json({ ok: true });
    }
    if (method === 'GET' && path === taskPath) return Response.json({ ok: true, tareas: server.tasks });
    if (method === 'DELETE' && path.startsWith(`${taskPath}/`)) {
      const id = decodeURIComponent(path.slice(taskPath.length + 1));
      server.writes.push([method, path]);
      if (server.denyWrite) return Response.json({ ok: false, error: server.denyWrite() }, { status: 403 });
      server.tasks = server.tasks.filter((task) => task.id !== id);
      return Response.json({ ok: true });
    }
    // PATCH /api/perfil: the stored display name changes, and the tasks the
    // board re-reads afterwards carry the new assignee name.
    if (method === 'PATCH' && path === '/api/perfil') {
      const fields = JSON.parse(body);
      server.writes.push([method, path, fields]);
      server.memberName = fields.nombreVisible.trim();
      server.tasks = server.tasks.map(task => task.responsable?.id === server.memberId
        ? { ...task, responsable: { ...task.responsable, nombre: server.memberName } }
        : task);
      return Response.json({ ok: true, nombre: server.memberName });
    }
    // Roster writes mirror the real rules: invites register as pending, and
    // a removal releases that member's assignments (0004 clear_revoked_membership).
    if (path === integrantesPath) {
      const fields = JSON.parse(body);
      server.writes.push([method, path, fields]);
      if (method === 'POST') return Response.json({ ok: true, mensaje: 'Invitación registrada. La persona tendrá acceso cuando confirme su enlace.' }, { status: 202 });
      if (method === 'PATCH') return Response.json({ ok: true });
      server.tasks = server.tasks.map(task => task.responsable?.id === fields.id ? { ...task, responsable: null } : task);
      return Response.json({ ok: true });
    }
    const fields = JSON.parse(body);
    server.writes.push([method, path, fields]);
    if (server.denyWrite) return Response.json({ ok: false, error: server.denyWrite() }, { status: 403 });
    if (method === 'POST' && path === taskPath) {
      const tarea = { ...server.tasks[0], id: 'TSK-002', titulo: fields.titulo };
      server.tasks.push(tarea);
      return Response.json({ ok: true, tarea }, { status: 201 });
    }
    if (method === 'PATCH' && path.startsWith(`${taskPath}/`)) {
      const id = decodeURIComponent(path.slice(taskPath.length + 1));
      const tarea = server.tasks.find(task => task.id === id);
      if (!tarea) return Response.json({ ok: false, error: 'Tarea no encontrada.' }, { status: 404 });
      Object.assign(tarea, fields);
      return Response.json({ ok: true, tarea });
    }
    assert.fail(`Unexpected request: ${method} ${path}`);
  });
  return server;
}

const liveBoard = sessionGuard => api.createApiBoard(1440, { equipo: liveTeam, member: liveMember, sessionGuard });

function assertUnchanged(board, server, before, stored, writes = []) {
  assert.deepEqual(board.snapshot(), before);
  assert.deepEqual(server.tasks, stored);
  assert.deepEqual(server.writes, writes);
}

test('live revalidation reports the new account and blocks both writes until re-entry', async t => {
  const server = liveApi(t);
  let notices = 0;
  const guard = api.createSessionGuard(liveMember.id, () => { notices++; });
  const board = await liveBoard(guard);
  const before = board.snapshot();
  const stored = structuredClone(server.tasks);
  assert.equal(await guard.revalidate(), 'current');
  assert.equal(notices, 0);
  server.memberId = 'usr-otra';
  assert.equal(await guard.revalidate(), 'changed');
  assert.equal(notices, 1);
  assert.deepEqual(await writeActions.create.run(board), changedSession);
  assert.deepEqual(await writeActions.update.run(board), changedSession);
  server.memberId = liveMember.id;
  assert.equal(await guard.revalidate(), 'changed');
  assert.deepEqual(await writeActions.create.run(board), changedSession);
  assert.equal(notices, 1);
  assertUnchanged(board, server, before, stored);
});

for (const [name, { run, request, denied }] of Object.entries(writeActions)) {
  test(`live ${name} checks the account before sending a write`, async t => {
    const server = liveApi(t);
    const board = await liveBoard();
    const before = board.snapshot();
    const stored = structuredClone(server.tasks);
    server.memberId = 'usr-otra';
    assert.deepEqual(await run(board), changedSession);
    assert.deepEqual(server.requests.slice(2), [['GET', '/api/equipos']]);
    assertUnchanged(board, server, before, stored);
  });

  test(`live ${name} replaces a 403 with the session notice if the account changed during the write`, async t => {
    const server = liveApi(t);
    const board = await liveBoard();
    const before = board.snapshot();
    const stored = structuredClone(server.tasks);
    server.denyWrite = () => { server.memberId = 'usr-otra'; return denied; };
    assert.deepEqual(await run(board), changedSession);
    assert.deepEqual(await run(board), changedSession);
    assert.deepEqual(server.requests.slice(2), [['GET', '/api/equipos'], request.slice(0, 2), ['GET', '/api/equipos']]);
    assertUnchanged(board, server, before, stored, [request]);
  });

  test(`live ${name} preserves a genuine 403 for the same member`, async t => {
    const server = liveApi(t);
    const board = await liveBoard();
    const before = board.snapshot();
    const stored = structuredClone(server.tasks);
    server.denyWrite = () => denied;
    assert.deepEqual(await run(board), { ok: false, message: denied });
    assertUnchanged(board, server, before, stored, [request]);
  });
}

test('an unchanged live session still creates and updates tasks', async t => {
  const server = liveApi(t);
  const board = await liveBoard();
  assert.deepEqual(await writeActions.create.run(board), { ok: true, id: 'TSK-002', message: 'Tarea «Nueva tarea» creada.' });
  assert.deepEqual(await writeActions.update.run(board), { ok: true, message: 'Tarea «Tarea propia» actualizada: Hecha.' });
  assert.deepEqual(server.requests.slice(2), [
    ['GET', '/api/equipos'], writeActions.create.request.slice(0, 2),
    ['GET', '/api/equipos'], writeActions.update.request.slice(0, 2)
  ]);
  assert.deepEqual(server.writes, [writeActions.create.request, writeActions.update.request]);
  assert.deepEqual(server.tasks.map(({ id, estado }) => [id, estado]), [['TSK-001', 'completada'], ['TSK-002', 'pendiente']]);
  assert.deepEqual(board.visibleTasks().map(({ id, status }) => [id, status]), [['TSK-001', 'Hecha'], ['TSK-002', 'Por hacer']]);
});

test('an unavailable live session check blocks the write without latching the notice', async t => {
  const server = liveApi(t);
  const board = await liveBoard();
  const before = board.snapshot();
  const stored = structuredClone(server.tasks);
  server.sessionStatus = 503;
  assert.deepEqual(await writeActions.create.run(board), { ok: false, message: 'No pudimos verificar tu sesión. Probá de nuevo.' });
  assertUnchanged(board, server, before, stored);
  server.sessionStatus = 200;
  assert.deepEqual(await writeActions.create.run(board), { ok: true, id: 'TSK-002', message: 'Tarea «Nueva tarea» creada.' });
  assert.equal(server.writes.length, 1);
});

test('the session change notice starts hidden and links to access from a focusable heading', async () => {
  const html = await readFile(new URL('../public/tablero.html', import.meta.url), 'utf8');
  const notice = html.match(/<section[^>]*id="session-change"[^>]*hidden[^>]*>([\s\S]*?)<\/section>/)?.[1];
  assert.ok(notice, 'the notice is hidden on first load');
  assert.match(notice, /<h1[^>]*id="session-change-title"[^>]*tabindex="-1"[^>]*>Tu sesión cambió en otra pestaña\.<\/h1>/);
  assert.match(notice, /<a href="\.\/acceso">Volvé a entrar<\/a>/);
});

test('sample notice opens its assigned task in My tasks without changing task data', () => {
  const board = createBoard(390);
  const before = board.snapshot();
  const target = before.tasks.find(task => task.id === before.notice.taskId);
  assert.equal(target.id, 'OPS-042');
  assert.equal(target.ownerId, before.me.id);
  board.navigate('inbox');
  assert.equal(board.snapshot().view, 'inbox');
  board.openAssignment();
  assert.equal(board.snapshot().view, 'my');
  assert.equal(board.selectedTask().id, target.id);
  assert.ok(board.visibleTasks().some(task => task.id === target.id));
  assert.deepEqual(board.snapshot().tasks, before.tasks);
});

test('openMyTask opens the assigned detail in My tasks, desktop and mobile, without forcing foreign tasks', () => {
  for (const width of [390, 1440]) {
    const board = createBoard(width);
    assert.equal(board.navigate('team'), true);
    assert.equal(board.openMyTask('OPS-041'), true, `width ${width}`);
    const state = board.snapshot();
    assert.equal(state.view, 'my');
    assert.equal(state.selectedTaskId, 'OPS-041');
    assert.equal(board.selectedTask().id, 'OPS-041');
    assert.ok(board.visibleTasks().every(task => task.ownerId === state.me.id));
    // A task that is not yours never gets forced into My tasks.
    assert.equal(board.openMyTask('OPS-043'), false, `width ${width}`);
    const after = board.snapshot();
    assert.equal(after.view, 'my');
    assert.equal(after.selectedTaskId, 'OPS-041', 'the previous selection is preserved');
    assert.deepEqual(after.tasks, state.tasks);
  }
});

test('live openMyTask moves to the signed-in task without extra requests', async t => {
  const server = liveApi(t);
  const board = await liveBoard();
  assert.equal(board.openMyTask('TSK-001'), true);
  const state = board.snapshot();
  assert.equal(state.view, 'my');
  assert.equal(state.selectedTaskId, 'TSK-001');
  assert.equal(board.openMyTask('TSK-404'), false);
  assert.deepEqual(board.snapshot(), state);
  assert.deepEqual(server.requests, [['GET', taskPath], ['GET', '/api/avisos']]);
});

test('live editTask saves through the existing PATCH and refreshes the board', async t => {
  const server = liveApi(t);
  const board = await liveBoard();
  const fields = { titulo: 'Título editado', descripcion: 'Descripción editada', prioridad: 'alta', vencimiento: '2026-11-02', responsable: liveMember.id };
  const result = await board.editTask('TSK-001', fields);
  assert.deepEqual(result, { ok: true, id: 'TSK-001', message: 'Tarea «Título editado» actualizada.' });
  assert.deepEqual(server.writes, [['PATCH', `${taskPath}/TSK-001`, fields]]);
  const updated = board.visibleTasks().find(task => task.id === 'TSK-001');
  assert.equal(updated.title, 'Título editado');
  assert.equal(updated.description, 'Descripción editada');
  assert.equal(updated.priority, 'Alta');
  assert.equal(updated.due, '2026-11-02');
});

test('live deleteTask removes a task in any status and refreshes the board', async t => {
  for (const estado of ['pendiente', 'en curso', 'completada', 'cancelada']) {
    const server = liveApi(t);
    server.tasks[0] = { ...server.tasks[0], estado };
    const board = await liveBoard();
    assert.deepEqual(await board.deleteTask('TSK-001'), { ok: true, message: 'Tarea «Tarea propia» eliminada del tablero.' }, estado);
    assert.deepEqual(server.writes, [['DELETE', `${taskPath}/TSK-001`]]);
    assert.deepEqual(server.tasks, []);
    const state = board.snapshot();
    assert.equal(state.tasks.length, 0);
    assert.equal(state.selectedTaskId, null, 'the deleted task stops being the selection');
    assert.equal(board.visibleTasks().length, 0);
  }
});

test('a rejected live delete leaves the board and the stored tasks unchanged', async t => {
  const server = liveApi(t);
  const board = await liveBoard();
  const before = board.snapshot();
  const stored = structuredClone(server.tasks);
  server.denyWrite = () => 'Sólo la coordinación puede eliminar tareas.';
  assert.deepEqual(await board.deleteTask('TSK-001'), { ok: false, message: 'Sólo la coordinación puede eliminar tareas.' });
  assertUnchanged(board, server, before, stored, [['DELETE', `${taskPath}/TSK-001`]]);
});

test('live deleteTask refuses integrantes and missing tasks without a request', async t => {
  const server = liveApi(t);
  const memberTeam = { ...liveTeam, rol: 'integrante' };
  const integrante = await api.createApiBoard(1440, { equipo: memberTeam, member: liveMember });
  assert.deepEqual(await integrante.deleteTask('TSK-001'), { ok: false, message: 'Sólo la coordinación puede eliminar tareas.' });
  const coordinator = await liveBoard();
  assert.deepEqual(await coordinator.deleteTask('TSK-404'), { ok: false, message: 'No se encontró la tarea en este equipo.' });
  assert.deepEqual(server.writes, [], 'a refused delete never reaches the server');
  assert.deepEqual(server.requests, [['GET', taskPath], ['GET', '/api/avisos'], ['GET', taskPath], ['GET', '/api/avisos']]);
});

test('S1: removing an integrante releases their tasks; a board refresh shows Sin asignar', async t => {
  const server = liveApi(t);
  server.tasks.push({ id: 'TSK-009', titulo: 'Tarea de Paula', estado: 'pendiente', prioridad: 'media', responsable: { id: 'usr-paula', nombre: 'Paula Suárez' } });
  const board = await liveBoard();
  assert.equal(board.selectedTask()?.id, 'TSK-009');
  assert.equal(board.visibleTasks().find(task => task.id === 'TSK-009').owner, 'Paula Suárez');
  assert.equal((await board.removeMember('usr-paula')).ok, true);
  // The loaded snapshot still shows the removed member until the page refreshes it.
  assert.equal(board.visibleTasks().find(task => task.id === 'TSK-009').owner, 'Paula Suárez');
  server.notices = [{ id: 'AVS-1', taskId: 'TSK-001', titulo: 'Te asignaron la tarea «Tarea propia»', cuerpo: 'Tarea propia', leido: false, creado: '2026-10-14T09:00:00.000Z', equipo: liveTeam.id }];
  await board.refresh();
  const released = board.visibleTasks().find(task => task.id === 'TSK-009');
  assert.equal(released.owner, 'Sin asignar');
  assert.equal(released.ownerId, null);
  assert.equal(released.initials, '');
  assert.equal(board.selectedTask()?.id, 'TSK-009', 'a still-visible selection survives the reload');
  assert.equal(board.snapshot().notices.length, 1, 'notices reload with the tasks');
  assert.deepEqual(server.requests.slice(2), [
    ['DELETE', integrantesPath],
    ['GET', taskPath],
    ['GET', '/api/avisos']
  ]);
});

test('S1: a perfil name change reloads task owners through the board refresh', async t => {
  const server = liveApi(t);
  const board = await liveBoard();
  assert.equal(board.visibleTasks()[0].owner, 'Valentina Ruiz');
  assert.deepEqual(await board.updateProfile('Valen Nueva'), { ok: true, nombre: 'Valen Nueva' });
  assert.equal(board.snapshot().me.name, 'Valen Nueva');
  await board.refresh();
  assert.equal(board.visibleTasks()[0].owner, 'Valen Nueva');
  assert.deepEqual(server.writes, [['PATCH', '/api/perfil', { nombreVisible: 'Valen Nueva' }]]);
  assert.deepEqual(server.requests.slice(2), [
    ['GET', '/api/equipos'], ['PATCH', '/api/perfil'],
    ['GET', taskPath], ['GET', '/api/avisos']
  ]);
});

test('S9: the roster invite forwards the optional mensaje to the equipos API', async t => {
  const server = liveApi(t);
  const board = await liveBoard();
  const fields = { email: 'nueva@ejemplo.com', rol: 'integrante', mensaje: '¡Sumate al equipo del tablero!' };
  assert.deepEqual(await board.inviteMember(fields), { ok: true, message: 'Invitación registrada. La persona tendrá acceso cuando confirme su enlace.' });
  assert.deepEqual(server.writes, [['POST', integrantesPath, fields]]);
  // An invite without mensaje keeps working exactly as before.
  const plain = { email: 'sin-mensaje@ejemplo.com', rol: 'coordinador' };
  assert.equal((await board.inviteMember(plain)).ok, true);
  assert.deepEqual(server.writes.at(-1), ['POST', integrantesPath, plain]);
});

test('the coordinator delete control appears for coordination on any task and confirms before deleting', async () => {
  const boardSource = await readFile(new URL('../public/board.mjs', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/board.css', import.meta.url), 'utf8');
  assert.ok(boardSource.includes('data-delete='), 'the delete control is wired');
  assert.ok(!boardSource.includes("task.status === 'Hecha'") && !boardSource.includes("task.status !== 'Hecha'"), 'D1: no status gate remains on the client control');
  assert.ok(boardSource.includes('window.confirm'), 'deletion asks for confirmation');
  assert.ok(boardSource.includes('deleteTask'), 'the control calls the DELETE task action');
  assert.ok(css.includes('.delete-task'), 'the control is styled');
});

test('live coordination updates the status of any task on the team board', async t => {
  const server = liveApi(t);
  server.tasks.push({ id: 'TSK-003', titulo: 'Tarea de otra persona', estado: 'pendiente', prioridad: 'media', responsable: { id: 'usr-otra', nombre: 'Otra Persona' } });
  const board = await liveBoard();
  assert.deepEqual(await board.updateStatus('TSK-003', 'En revisión'), { ok: true, message: 'Tarea «Tarea de otra persona» actualizada: En revisión.' });
  assert.deepEqual(server.writes, [['PATCH', `${taskPath}/TSK-003`, { estado: 'en revision' }]]);
  assert.equal(board.visibleTasks().find(task => task.id === 'TSK-003').status, 'En revisión');
});

test('a live integrante still cannot update a status they do not own, even on the team board', async t => {
  const server = liveApi(t);
  server.tasks.push({ id: 'TSK-003', titulo: 'Tarea de otra persona', estado: 'pendiente', prioridad: 'media', responsable: { id: 'usr-otra', nombre: 'Otra Persona' } });
  const memberTeam = { ...liveTeam, rol: 'integrante' };
  const board = await api.createApiBoard(1440, { equipo: memberTeam, member: liveMember });
  const before = board.snapshot();
  const stored = structuredClone(server.tasks);
  assert.deepEqual(await board.updateStatus('TSK-003', 'Hecha'), { ok: false, message: 'Sólo podés actualizar las tareas que tenés asignadas.' });
  assertUnchanged(board, server, before, stored);
});

test('the team detail gives coordination a status control with the same guard as Nueva tarea', async () => {
  const boardSource = await readFile(new URL('../public/board.mjs', import.meta.url), 'utf8');
  assert.ok(boardSource.includes('Actualizar el estado</label>'), 'S3: coordinator status control copy');
  assert.ok(boardSource.includes("state.view === 'team' && editingBoard.canCreateTasks"), 'S3: the submit path accepts the coordinator team view');
  assert.ok(boardSource.includes('data-update='), 'S3: the control reuses the status update form');
});

test('S1: programmatic focus keeps working for readers while the ring stays keyboard-only', async () => {
  const css = await readFile(new URL('../public/board.css', import.meta.url), 'utf8');
  const acceso = await readFile(new URL('../public/acceso.html', import.meta.url), 'utf8');
  assert.ok(css.includes('[tabindex="-1"]:focus-visible'), 'S1: the tabindex=-1 ring is :focus-visible only');
  assert.ok(!css.includes('[tabindex="-1"]:focus {'), 'S1: no unconditional ring on programmatic focus');
  assert.match(acceso, /<h2 id="session-title" class="keyboard-focus-ring" tabindex="-1">Elegí tu equipo<\/h2>/, 'S1: the access heading stays a script focus target');
});

test('S2: the whole row and card open the detail; rows add no tab stop of their own', async () => {
  const source = await readFile(new URL('../public/board.mjs', import.meta.url), 'utf8');
  assert.ok(source.includes('<tr data-task-id="${task.id}" data-task="${task.id}"'), 'S2: desktop rows carry data-task');
  assert.ok(source.includes('<article class="task-card${teamView ? \' team-task-card\' : \'\'}" data-task-id="${task.id}" data-task="${task.id}"'), 'S2: mobile cards carry data-task');
  assert.ok(source.includes("closest('.expanded')"), 'S2: a tap inside the open detail never toggles it');
  assert.ok(!source.match(/<tr[^>]*tabindex/), 'S2: the row adds no tab stop');
});

test('S4: the responsable selector invites a new integrante without blocking a save', async () => {
  const html = await readFile(new URL('../public/tablero.html', import.meta.url), 'utf8');
  const source = await readFile(new URL('../public/board.mjs', import.meta.url), 'utf8');
  const memberSelect = html.match(/<select id="create-member"[^>]*>/)?.[0] ?? '';
  assert.ok(memberSelect, 'the responsable selector exists');
  assert.ok(!memberSelect.includes('required'), 'S4: a task can be saved without a responsable');
  assert.ok(html.includes('id="task-invite-dialog"'), 'S4: the invite modal exists');
  for (const id of ['task-invite-name', 'task-invite-email', 'task-invite-role', 'task-invite-message']) {
    assert.ok(html.includes(`id="${id}"`), `S4: the modal collects ${id}`);
  }
  assert.ok(source.includes("new Option('Invitar un nuevo integrante'"), 'S4: the selector offers the invite option');
  assert.ok(source.includes('pendiente de confirmación'), 'P4: pending invitees are visible in the selector');
  assert.ok(!html.includes('id="create-invite-email"'), 'the old inline invite block moved into the modal');
});

test('a rejected live edit leaves the stored task and the board unchanged', async t => {
  const server = liveApi(t);
  const board = await liveBoard();
  const before = board.snapshot();
  const stored = structuredClone(server.tasks);
  server.denyWrite = () => 'No podés modificar esos campos.';
  assert.deepEqual(await board.editTask('TSK-001', { titulo: 'No pasa' }), { ok: false, message: 'No podés modificar esos campos.' });
  assertUnchanged(board, server, before, stored, [['PATCH', `${taskPath}/TSK-001`, { titulo: 'No pasa' }]]);
});

test('opening a live notice deletes it server-side and empties the inbox', async t => {
  const server = liveApi(t);
  server.notices = [{ id: 'AVS-1', taskId: 'TSK-001', titulo: 'Te asignaron la tarea «Tarea propia»', cuerpo: 'Tarea propia', leido: false, creado: '2026-10-14T09:00:00.000Z', equipo: liveTeam.id }];
  const board = await liveBoard();
  assert.equal(board.snapshot().notices.length, 1);
  await board.openNotice('AVS-1');
  assert.deepEqual(server.requests.at(-3), ['DELETE', '/api/avisos/AVS-1']);
  assert.deepEqual(server.requests.slice(-2), [['GET', taskPath], ['GET', '/api/avisos']], 'opening a notice reloads the board behind it');
  const state = board.snapshot();
  assert.equal(state.view, 'my');
  assert.equal(state.selectedTaskId, 'TSK-001');
  assert.equal(state.notices.length, 0);
  assert.equal(state.notice, null);
});

test('a failed notice delete keeps the notice and the current view', async t => {
  const server = liveApi(t);
  server.notices = [{ id: 'AVS-1', taskId: 'TSK-001', titulo: 'Te asignaron la tarea «Tarea propia»', cuerpo: 'Tarea propia', leido: false, creado: '2026-10-14T09:00:00.000Z', equipo: liveTeam.id }];
  server.denyNoticeDelete = true;
  const board = await liveBoard();
  const before = board.snapshot();
  await board.openNotice('AVS-1');
  assert.deepEqual(board.snapshot(), before);
});

test('the board copy and chrome follow the approved coordinación changes', async () => {
  const boardSource = await readFile(new URL('../public/board.mjs', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/board.css', import.meta.url), 'utf8');
  const html = await readFile(new URL('../public/tablero.html', import.meta.url), 'utf8');
  assert.ok(!boardSource.includes('Visible para vos'), 'S3: the read-only box is gone');
  assert.ok(!boardSource.includes('Esta tarea está a tu cargo'), 'S4: the owned-task box is gone');
  assert.ok(boardSource.includes('Ver en mis tareas'), 'S3: the My tasks link replaces it');
  assert.ok(boardSource.includes('openMyTask'), 'S3: the helper is wired');
  assert.ok(boardSource.includes('Solo los integrantes de tu equipo pueden ver las tareas asignadas'), 'S6: the new copy');
  assert.ok(boardSource.includes('<strong>Datos reales de tu equipo.</strong>'), 'S6: keeps the initial strong');
  assert.ok(boardSource.includes('data-edit'), 'S2: the pencil edit control exists');
  for (const state of ['todo', 'progress', 'review', 'done', 'cancelled']) {
    assert.ok(css.includes(`.status.${state} {`), `S5: color class for ${state}`);
  }
});

test('S1/S9 wiring: the page reloads the live board after roster and perfil changes, and forwards the roster mensaje', async () => {
  const source = await readFile(new URL('../public/board.mjs', import.meta.url), 'utf8');
  const html = await readFile(new URL('../public/tablero.html', import.meta.url), 'utf8');
  const saveRoster = source.match(/async function saveRoster\([\s\S]*?\n\}\n/)?.[0] ?? '';
  assert.ok(saveRoster, 'saveRoster exists');
  assert.ok(/reloadBoard/.test(saveRoster), 'S1: saveRoster can reload the live board');
  assert.ok(/await board\.refresh\(\)/.test(saveRoster), 'S1: a successful removal reloads the live model');
  assert.ok(/render\(\)/.test(saveRoster), 'S1: the dashboard re-renders from the reloaded model');
  const removal = source.match(/rosterList\.addEventListener\('click'[\s\S]*?\n\}\);/)?.[0] ?? '';
  assert.ok(removal.includes('board.removeMember(id)'), 'PRESERVE: removals still go through removeMember');
  assert.ok(removal.includes('reloadBoard: true'), 'S1: the removal path asks for the board reload');
  const roleChange = source.match(/rosterList\.addEventListener\('submit'[\s\S]*?\n\}\);/)?.[0] ?? '';
  assert.ok(roleChange.includes('changeMemberRole'), 'PRESERVE: role changes keep their request');
  assert.ok(!roleChange.includes('reloadBoard'), 'a role change never needs a board reload');
  const settings = source.match(/settingsForm\?\.addEventListener\('submit'[\s\S]*?\n\}\);/)?.[0] ?? '';
  assert.ok(settings.includes('board.updateProfile(nombreVisible)'), 'PRESERVE: the settings flow keeps saving through updateProfile');
  assert.ok(/board\.refresh\(\)/.test(settings), 'S1: the settings flow reloads the board after a name change');
  assert.ok(settings.includes('applySessionChrome()'), 'PRESERVE: the session chrome still updates');
  const inviteForm = html.match(/<form id="invite-form"[\s\S]*?<\/form>/)?.[0] ?? '';
  assert.ok(inviteForm, 'the roster invite form exists');
  assert.match(inviteForm, /<textarea[^>]*id="invite-message"[^>]*name="mensaje"[^>]*maxlength="1000"/, 'S9: the roster form collects the optional mensaje, capped like the server');
  const rosterInvite = source.match(/inviteForm\.addEventListener\('submit'[\s\S]*?\n\}\);/)?.[0] ?? '';
  assert.ok(rosterInvite.includes('mensaje: fields.mensaje'), 'S9: the roster form forwards the mensaje to the equipos API');
  const taskInvite = source.match(/taskInviteForm\.addEventListener\('submit'[\s\S]*?\n\}\);/)?.[0] ?? '';
  assert.ok(taskInvite.includes('nombre: fields.nombre'), 'PRESERVE: the nueva-tarea modal keeps its own fields');
  assert.ok(taskInvite.includes('mensaje: fields.mensaje'), 'PRESERVE: the nueva-tarea modal still sends its mensaje');
});

test('feedback: row actions, empty copy, inbox badge, wider user card and title-first copy', async () => {
  const source = await readFile(new URL('../public/board.mjs', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/board.css', import.meta.url), 'utf8');
  const html = await readFile(new URL('../public/tablero.html', import.meta.url), 'utf8');
  const state = await readFile(new URL('../public/board-state.mjs', import.meta.url), 'utf8');
  // S3: coordination gets the same edit and delete controls on each team row.
  const renderTable = source.match(/function renderTable\([\s\S]*?\n\}/)?.[0] ?? '';
  assert.ok(renderTable, 'renderTable exists');
  assert.ok(renderTable.includes('data-edit="${escape(task.id)}"'), 'S3: rows carry the edit control');
  assert.ok(renderTable.includes('data-delete="${escape(task.id)}"'), 'S3: rows carry the delete control');
  assert.ok(renderTable.includes('aria-label="Editar la tarea: ${escape(task.title)}"'), 'S3: the row control names the task by title');
  assert.ok(css.includes('.row-actions'), 'S3: the actions cell is styled');
  // S7: each view has its own empty copy.
  assert.ok(source.includes('No hay tareas para mostrar en el tablero del equipo'), 'S7: the team view has its own empty copy');
  assert.ok(source.includes('Consultá el tablero del equipo'), 'S7: the My tasks copy keeps the pointer');
  // S12: a subtle badge counts pending avisos on the navigation entry.
  assert.ok(html.includes('id="nav-inbox-count"'), 'S12: the nav badge exists');
  assert.ok(css.includes('.nav-badge'), 'S12: the badge is styled');
  assert.ok(source.includes("$('nav-inbox-count')"), 'S12: render updates the badge');
  // S14: the user menu stops duplicating access.
  assert.ok(!html.includes('✉ Acceso'), 'S14: the Acceso entry is gone');
  assert.ok(html.includes('Crear equipo'), 'S14: creating a team stays reachable');
  // S13: copy addressed to the user names the task, never its id.
  assert.ok(!source.includes('la tarea ${task.id}'), 'S13: the delete confirm uses the title');
  assert.ok(!source.includes('<span class="eyebrow">${selected.id}</span>'), 'S13: the detail header drops the raw id');
  assert.ok(!state.includes('en esta demo: ${id}'), 'S13: the demo status message uses the title');
  // S2: the settings input shares the form control styling.
  assert.ok(css.includes('.full-field input'), 'S2: the settings input is styled like every other field');
  // S5: the user card grows 30%.
  assert.ok(css.includes('min(390px, calc(100vw - 32px))'), 'S5: the profile panel is 30% wider');
  // S6: the members control reads as a button.
  const members = css.match(/\.menu-team-members \{[^}]*\}/)?.[0] ?? '';
  assert.match(members, /border: 1px solid/, 'S6: the members control shows a border');
});

test('S4: detail cards, the user menu and dialogs animate, with animated layout shifts', async () => {
  const source = await readFile(new URL('../public/board.mjs', import.meta.url), 'utf8');
  const css = await readFile(new URL('../public/board.css', import.meta.url), 'utf8');
  assert.ok(css.includes('@keyframes detail-in'), 'S4: the desktop detail animates in');
  assert.ok(css.includes('@keyframes detail-out'), 'S4: the desktop detail animates out');
  assert.ok(css.includes('@keyframes expand-in'), 'S4: the mobile detail animates in');
  assert.ok(css.includes('@keyframes panel-in'), 'S4: the user card animates in');
  assert.ok(css.includes('@keyframes dialog-in'), 'S4: dialogs animate in');
  assert.ok(/\.layout \{[^}]*transition: grid-template-columns/.test(css), 'S4: the widening table shift is animated');
  assert.ok(css.includes('.detail.closing'), 'S4: the desktop close plays an exit animation');
  assert.ok(source.includes("classList.add('closing')"), 'S4: the page choreographs the detail close');
  assert.ok(css.includes('prefers-reduced-motion'), 'S4: reduced motion keeps disabling all of it');
});

test('S8: the API board reloads pending notices without refetching tasks', async t => {
  const server = liveApi(t);
  const board = await liveBoard();
  assert.equal(board.snapshot().notices.length, 0);
  server.notices = [{ id: 'AVS-2', taskId: 'TSK-001', titulo: 'Te asignaron la tarea «Tarea propia»', cuerpo: 'Tarea propia', leido: false, creado: '2026-10-14T09:00:00.000Z', equipo: liveTeam.id }];
  assert.equal(typeof board.refreshNotices, 'function', 'S8: the model exposes a notice refresh');
  await board.refreshNotices();
  const state = board.snapshot();
  assert.equal(state.notices.length, 1);
  assert.equal(state.notice.id, 'AVS-2');
  assert.equal(state.notice.titulo, 'Te asignaron la tarea «Tarea propia»', 'S13: the notice copy stays title-first');
  assert.deepEqual(server.requests.at(-1), ['GET', '/api/avisos']);
  assert.equal(server.requests.filter(([method, path]) => method === 'GET' && path === taskPath).length, 1, 'a notice refresh never refetches tasks');
});

test('S8: the live page polls avisos while visible and announces new ones by title', async () => {
  const source = await readFile(new URL('../public/board.mjs', import.meta.url), 'utf8');
  const poll = source.match(/async function pollLiveNotices\(\)[\s\S]*?\n\}/)?.[0] ?? '';
  assert.ok(poll, 'S8: the page owns a notice poll');
  assert.ok(poll.includes('refreshNotices()'), 'S8: the poll uses the notice refresh');
  assert.ok(/demo \|\| noticePollBusy|noticePollBusy \|\| demo/.test(poll), 'S8: demo mode never polls');
  assert.ok(poll.includes('switchingTeam || taskDraft?.saving || rosterBusy'), 'S8: a poll skips mid-mutation states');
  assert.ok(poll.includes('newUnseen[0].titulo'), 'S13: a new assignment announces its own title');
  assert.match(source, /setInterval\([\s\S]*?NOTICE_POLL_MS/, 'S8: a light interval keeps polling while the tab is open');
  assert.ok(source.includes('const NOTICE_POLL_MS = 30_000'), 'S8: the agreed 30-second cadence');
  assert.ok((source.match(/void pollLiveNotices\(\)/g) ?? []).length >= 2, 'S8: focus and visibilitychange both trigger the poll');
  assert.ok(source.includes("document.visibilityState === 'visible'"), 'S8: hidden tabs stay quiet');
  assert.ok(poll.includes('current.refresh()'), 'UX: a new notice also reloads the tasks behind it');
});

test('opening a notice lands on its task in Mis tareas even when the notice outran the task list', async t => {
  const server = liveApi(t);
  const board = await liveBoard();
  // The assignment lands server-side after the board loaded: the notice-only
  // poll can see it before any task reload.
  server.tasks.push({ id: 'TSK-010', titulo: 'Tarea recién asignada', estado: 'pendiente', prioridad: 'media', responsable: { id: liveMember.id, nombre: liveMember.name } });
  server.notices.push({ id: 'AVS-9', taskId: 'TSK-010', titulo: 'Te asignaron la tarea «Tarea recién asignada»', cuerpo: 'Tarea propia', leido: false, creado: '2026-10-14T09:00:00.000Z', equipo: liveTeam.id });
  await board.refreshNotices();
  assert.ok(board.snapshot().notices.some(notice => notice.id === 'AVS-9'));
  assert.ok(!board.visibleTasks().some(task => task.id === 'TSK-010'), 'the task is not loaded yet');
  await board.openNotice('AVS-9');
  const state = board.snapshot();
  assert.equal(state.view, 'my');
  assert.equal(state.selectedTaskId, 'TSK-010');
  assert.equal(board.selectedTask()?.id, 'TSK-010');
  assert.ok(board.visibleTasks().some(task => task.id === 'TSK-010'), 'UX: the task is in Mis tareas without a page reload');
  assert.equal(state.notices.length, 0, 'the notice is gone');
  assert.deepEqual(server.requests.slice(-3), [
    ['DELETE', '/api/avisos/AVS-9'],
    ['GET', taskPath],
    ['GET', '/api/avisos']
  ], 'opening a notice deletes it and reloads the board behind it');
});
