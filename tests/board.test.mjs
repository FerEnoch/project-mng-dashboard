import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { BREAKPOINT, createBoard, formatDate, navigation } from '../public/board-state.mjs';

test('Spanish document, navigation and sample content', async () => {
  const html = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
  assert.match(html, /<html lang="es">/);
  assert.match(html, /type="module" src="\.\/board\.mjs"/);
  assert.deepEqual(navigation, { my: 'Mis tareas', team: 'Tablero del equipo', inbox: 'Avisos' });
  for (const [view, label] of Object.entries(navigation)) {
    assert.ok(html.includes(`data-view="${view}"`));
    assert.ok(html.includes(`>${label}</span>`));
  }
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

test('team board exposes six team tasks; My tasks filters to the two assignments', () => {
  const board = createBoard(1440);
  const initial = board.snapshot();
  assert.equal(board.visibleTasks().length, 6);
  assert.ok(board.visibleTasks().every(task => task.teamId === initial.team.id));
  board.navigate('my');
  assert.deepEqual(board.visibleTasks().map(task => task.id), ['OPS-041', 'OPS-042']);
  assert.ok(board.visibleTasks().every(task => task.ownerId === initial.me.id));
  board.navigate('team');
  assert.equal(board.visibleTasks().length, 6);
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
