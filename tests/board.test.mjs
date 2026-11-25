import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BREAKPOINT, createBoard, formatDate, navigation } from '../public/board-state.mjs';
import * as api from '../public/board-api.mjs';

test('Spanish document, navigation and sample content', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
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
    ok: true, message: 'Estado actualizado en esta demo: OPS-041 · Hecha.'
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
    requests: [],
    writes: [],
    denyWrite: null
  };
  t.mock.method(globalThis, 'fetch', async (path, { method = 'GET', body } = {}) => {
    server.requests.push([method, path]);
    if (path === '/api/equipos') return Response.json({ ok: true, id: server.memberId, equipos: [liveTeam] }, { status: server.sessionStatus });
    if (path === '/api/avisos') return Response.json({ ok: true, avisos: [] });
    if (method === 'GET' && path === taskPath) return Response.json({ ok: true, tareas: server.tasks });
    const fields = JSON.parse(body);
    server.writes.push([method, path, fields]);
    if (server.denyWrite) return Response.json({ ok: false, error: server.denyWrite() }, { status: 403 });
    if (method === 'POST' && path === taskPath) {
      const tarea = { ...server.tasks[0], id: 'TSK-002', titulo: fields.titulo };
      server.tasks.push(tarea);
      return Response.json({ ok: true, tarea }, { status: 201 });
    }
    if (method === 'PATCH' && path === `${taskPath}/TSK-001`) {
      const tarea = server.tasks[0] = { ...server.tasks[0], ...fields };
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
  assert.deepEqual(await writeActions.create.run(board), { ok: true, id: 'TSK-002', message: 'Tarea TSK-002 creada.' });
  assert.deepEqual(await writeActions.update.run(board), { ok: true, message: 'Tarea TSK-001 actualizada: Hecha.' });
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
  assert.deepEqual(await writeActions.create.run(board), { ok: true, id: 'TSK-002', message: 'Tarea TSK-002 creada.' });
  assert.equal(server.writes.length, 1);
});

test('the session change notice starts hidden and links to access from a focusable heading', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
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
