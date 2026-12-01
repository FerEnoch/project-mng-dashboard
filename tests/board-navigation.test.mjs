import test from 'node:test';
import assert from 'node:assert/strict';
import { createApiBoard, teamBoardUrl } from '../public/board-api.mjs';

const team = { id: 'eq-1', nombre: 'Equipo', rol: 'integrante' };
const member = { id: 'me', name: 'Miembro' };
const mine = { id: 'one', titulo: 'Propia', estado: 'pendiente', prioridad: 'media', responsable: { id: 'me', nombre: 'Miembro' } };
const other = { ...mine, id: 'two', titulo: 'Ajena', responsable: { id: 'other', nombre: 'Otra' } };

function mockFetch(t, tasks) {
  t.mock.method(globalThis, 'fetch', async path => {
    if (path === '/api/equipos') return Response.json({ ok: true, id: member.id, nombre: member.name, equipos: [team] });
    if (path === '/api/avisos') return Response.json({ ok: true, avisos: [] });
    if (path === '/api/equipos/eq-1/tareas') return Response.json({ ok: true, tareas: tasks });
    throw new Error(`Unexpected request ${path}`);
  });
}

let sequence = 0;
async function page(t, width, search, tasks) {
  mockFetch(t, tasks);
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) elements.set(id, {
      id, dataset: {}, hidden: true, classList: { add() {}, remove() {}, contains() { return false; } },
      addEventListener(type, fn) { this[`on${type}`] = fn; },
      setAttribute() {}, removeAttribute() {}, replaceChildren() {}, querySelector() { return null; }, querySelectorAll() { return []; }
    });
    return elements.get(id);
  };
  const buttons = ['my', 'team', 'inbox'].map(view => Object.assign(element(`nav-${view}`), { dataset: { view } }));
  const body = { dataset: {} };
  const document = { body, visibilityState: 'hidden', getElementById: element, querySelector: element,
    querySelectorAll: selector => selector === '.navigation [data-view]' ? buttons : [], addEventListener() {} };
  const url = new URL(`https://example.test/tablero${search}`);
  const window = { innerWidth: width, location: url, history: { replaceState() {} },
    matchMedia: () => ({ matches: width <= 850, addEventListener() {} }), addEventListener() {} };
  const Option = function (text, value) { Object.assign(this, { text, value }); };
  const localStorage = { getItem() { return null; }, setItem() {} };
  for (const [key, value] of Object.entries({ window, document, Option, localStorage, CSS: { escape: x => x } })) {
    const previous = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
    t.after(() => previous ? Object.defineProperty(globalThis, key, previous) : Reflect.deleteProperty(globalThis, key));
  }
  t.mock.method(globalThis, 'setInterval', () => 0);
  await import(`../public/board.mjs?navigation-test=${sequence++}`);
  return { body, element };
}

for (const width of [850, 851]) {
  test(`explicit My tasks stays selected without assignments at ${width}`, async t => {
    const ui = await page(t, width, '?vista=mis-tareas', [other]);
    assert.equal(ui.body.dataset.view, 'my');
    assert.match(ui.element('tasks').innerHTML, /No hay tareas para mostrar en esta vista/);
  });
  test(`explicit team link opens team with assignments at ${width}`, async t => {
    const url = new URL(teamBoardUrl(team.id), 'https://example.test/');
    const ui = await page(t, width, url.search, [mine, other]);
    assert.equal(ui.body.dataset.view, 'team');
    assert.match(ui.element('tasks').innerHTML, /Ajena/);
  });
}

test('default mobile entry depends on assignments', async t => {
  const ui = await page(t, 390, '', []);
  assert.equal(ui.body.dataset.view, 'team');
});

test('refresh preserves the selected empty My tasks view', async t => {
  const tasks = [other];
  mockFetch(t, tasks);
  const board = await createApiBoard(390, { equipo: team, member });
  assert.equal(board.navigate('my'), true);
  await board.refresh();
  assert.equal(board.snapshot().view, 'my');
  assert.deepEqual(board.visibleTasks(), []);
  assert.deepEqual(tasks, [other]);
});

test('refresh preserves team view and updates tasks', async t => {
  const tasks = [mine];
  mockFetch(t, tasks);
  const board = await createApiBoard(390, { equipo: team, member });
  assert.equal(board.snapshot().view, 'my');
  assert.equal(board.navigate('team'), true);
  tasks.push(other);
  await board.refresh();
  assert.equal(board.snapshot().view, 'team');
  assert.equal(board.visibleTasks().length, 2);
});
