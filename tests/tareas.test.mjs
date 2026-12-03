import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTestD1 } from '../tools/sqlite-d1.mjs';
import { onRequestPost as confirmar } from '../functions/api/acceso/confirmar.js';
import { listarTareas, crearTarea, actualizarTarea, eliminarTarea } from '../functions/_shared/tareas.mjs';
import { listarAvisos, marcarAvisoLeido } from '../functions/_shared/avisos.mjs';
import { onRequestDelete as quitarIntegrante } from '../functions/api/equipos/[equipo]/integrantes.js';

const ACCESS_SCHEMA = readFileSync(new URL('../migrations/0001_access.sql', import.meta.url), 'utf8');
const TASK_SCHEMA = [
  readFileSync(new URL('../migrations/0002_tareas.sql', import.meta.url), 'utf8'),
  readFileSync(new URL('../migrations/0003_avisos.sql', import.meta.url), 'utf8'),
  readFileSync(new URL('../migrations/0004_equipos-bootstrap.sql', import.meta.url), 'utf8'),
  readFileSync(new URL('../migrations/0005_pending-task-assign.sql', import.meta.url), 'utf8')
].join('\n');
const ORIGIN = 'https://tablero.example';

function seed() {
  const db = createTestD1(`${ACCESS_SCHEMA}\n${TASK_SCHEMA}`);
  const now = new Date().toISOString();
  db.exec(`INSERT INTO teams (id,name,created_at) VALUES ('eq-operaciones','Operaciones de clientes','${now}')`);
  db.exec(`INSERT INTO teams (id,name,created_at) VALUES ('eq-privado','Equipo de otra organización','${now}')`);
  db.exec(`INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-valentina','valentina.ruiz@ejemplo.com','Valentina Ruiz',1,'${now}')`);
  db.exec(`INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-integrante','integrante@ejemplo.com','Integrante Norte',1,'${now}')`);
  db.exec(`INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-otro','otro@ejemplo.com','Otro Integrante',1,'${now}')`);
  db.exec(`INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-valentina','eq-operaciones','coordinador','${now}')`);
  db.exec(`INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-integrante','eq-operaciones','integrante','${now}')`);
  db.exec(`INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-otro','eq-privado','coordinador','${now}')`);
  db.exec(`INSERT INTO tasks (id,team_id,title,description,status,priority,assignee_id,created_by,due_date,created_at,updated_at) VALUES ('TSK-0001','eq-operaciones','Revisar el presupuesto de imprenta','Comparar la versión revisada con las 250 unidades acordadas.','en curso','alta','usr-integrante','usr-valentina','2026-10-15','${now}','${now}')`);
  db.exec(`INSERT INTO tasks (id,team_id,title,description,status,priority,assignee_id,created_by,due_date,created_at,updated_at) VALUES ('TSK-0002','eq-operaciones','Actualizar el listado de clientes','','pendiente','media','usr-valentina','usr-valentina',NULL,'${now}','${now}')`);
  db.exec(`INSERT INTO tasks (id,team_id,title,description,status,priority,assignee_id,created_by,due_date,created_at,updated_at) VALUES ('TSK-9999','eq-privado','Tarea de otro equipo','','pendiente','media','usr-otro','usr-otro',NULL,'${now}','${now}')`);
  return db;
}

function makeEnv(db) {
  // Assignment email delivery is exercised with a fake provider in avisos.test.mjs.
  return { DB: db, APP_ORIGIN: ORIGIN };
}

function request(method, path, body, headers = {}) {
  return new Request(`${ORIGIN}${path}`, {
    method,
    headers: { 'content-type': 'application/json', origin: ORIGIN, ...headers },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

async function call(handler, req, env, params = {}) {
  const pending = [];
  const response = await handler({ request: req, env, waitUntil: (promise) => pending.push(promise), params });
  await Promise.allSettled(pending);
  return response;
}

// Sessions are created directly with a known cookie value, because the
// emailed token only exists inside the mailer.
async function sessionFor(db, userId) {
  const env = makeEnv(db);
  const { createHash, randomBytes } = await import('node:crypto');
  const token = randomBytes(32).toString('base64url');
  const now = new Date().toISOString();
  const expires = new Date(Date.now() + 3600_000).toISOString();
  db.exec(`INSERT INTO sessions (id,user_id,token_hash,created_at,expires_at,revoked_at) VALUES ('ses-${userId}','${userId}','${createHash('sha256').update(token).digest('hex')}','${now}','${expires}',NULL)`);
  return { env, cookie: `__Host-board_session=${token}` };
}

test('un miembro ve las tareas de su equipo y no las de otro', async () => {
  const db = seed();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-integrante');
    const propias = await call(listarTareas, request('GET', '/api/equipos/eq-operaciones/tareas', undefined, { cookie }), env, { equipo: 'eq-operaciones' });
    assert.equal(propias.status, 200);
    const listado = await propias.json();
    assert.equal(listado.tareas.length, 2);
    assert.ok(listado.tareas.every((task) => task.titulo !== 'Tarea de otro equipo'));

    const ajenas = await call(listarTareas, request('GET', '/api/equipos/eq-privado/tareas', undefined, { cookie }), env, { equipo: 'eq-privado' });
    assert.equal(ajenas.status, 404);

    const sinSesion = await call(listarTareas, request('GET', '/api/equipos/eq-operaciones/tareas'), env, { equipo: 'eq-operaciones' });
    assert.equal(sinSesion.status, 401);
  } finally {
    db.close();
  }
});

test('todo integrante ve los nombres y roles activos, sólo dentro de su equipo', async () => {
  const { onRequestGet } = await import('../functions/api/equipos/[equipo]/integrantes.js');
  const db = seed();
  try {
    const now = new Date().toISOString();
    db.exec(`INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-inactivo','inactivo@ejemplo.com','Integrante inactivo',0,'${now}')`);
    db.exec(`INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-inactivo','eq-operaciones','integrante','${now}')`);
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    const member = await sessionFor(db, 'usr-integrante');
    const get = (equipo, headers) => request('GET', `/api/equipos/${equipo}/integrantes`, undefined, headers);
    const tareas = () => call(listarTareas, request('GET', '/api/equipos/eq-operaciones/tareas', undefined, { cookie }), env, { equipo: 'eq-operaciones' });
    const before = await (await tareas()).json();

    const integrantes = [
      { id: 'usr-integrante', nombre: 'Integrante Norte', rol: 'integrante' },
      { id: 'usr-valentina', nombre: 'Valentina Ruiz', rol: 'coordinador' }
    ];
    for (const [caso, userCookie, payload] of [
      ['integrante', member.cookie, { ok: true, integrantes }],
      ['coordinación', cookie, { ok: true, integrantes, pendientes: [] }]
    ]) {
      const list = await call(onRequestGet, get('eq-operaciones', { cookie: userCookie }), env, { equipo: 'eq-operaciones' });
      assert.equal(list.status, 200, caso);
      assert.equal(list.headers.get('cache-control'), 'no-store');
      assert.deepEqual(await list.json(), payload, caso);
    }

    for (const [equipo, headers, status, error] of [
      ['eq-operaciones', {}, 401, 'Sesión inválida o vencida.'],
      ['eq-privado', { cookie }, 404, 'Equipo no encontrado.'],
      ['eq-faltante', { cookie }, 404, 'Equipo no encontrado.']
    ]) {
      const rejected = await call(onRequestGet, get(equipo, headers), env, { equipo });
      assert.equal(rejected.status, status);
      assert.deepEqual(await rejected.json(), { ok: false, error });
    }
    assert.deepEqual(await (await tareas()).json(), before);
  } finally {
    db.close();
  }
});

test('un integrante no puede crear tareas', async () => {
  const db = seed();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-integrante');
    const response = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', { titulo: 'Tarea inventada' }, { cookie }), env, { equipo: 'eq-operaciones' });
    assert.equal(response.status, 403);
    assert.equal(db.query('SELECT COUNT(*) AS total FROM tasks')[0].total, 3);
  } finally {
    db.close();
  }
});

test('la coordinación crea una tarea con responsable del equipo', async () => {
  const db = seed();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    const response = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', {
      titulo: 'Confirmar la sala del cliente',
      descripcion: 'Llamar al local.',
      prioridad: 'alta',
      responsable: 'usr-integrante',
      vencimiento: '2026-10-20'
    }, { cookie }), env, { equipo: 'eq-operaciones' });
    assert.equal(response.status, 201);
    const tarea = (await response.json()).tarea;
    assert.equal(tarea.titulo, 'Confirmar la sala del cliente');
    assert.equal(tarea.estado, 'pendiente');
    assert.equal(tarea.prioridad, 'alta');
    assert.equal(tarea.responsable.id, 'usr-integrante');
    assert.equal(tarea.vencimiento, '2026-10-20');
  } finally {
    db.close();
  }
});

test('no se puede asignar a alguien de otro equipo', async () => {
  const db = seed();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    const response = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', {
      titulo: 'Tarea mal asignada',
      responsable: 'usr-otro'
    }, { cookie }), env, { equipo: 'eq-operaciones' });
    assert.equal(response.status, 400);
    assert.equal(db.query('SELECT COUNT(*) AS total FROM tasks')[0].total, 3);
  } finally {
    db.close();
  }
});

test('el responsable actualiza el estado de su tarea', async () => {
  const db = seed();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-integrante');
    const response = await call(actualizarTarea, request('PATCH', '/api/equipos/eq-operaciones/tareas/TSK-0001', { estado: 'completada' }, { cookie }), env, { equipo: 'eq-operaciones', tarea: 'TSK-0001' });
    assert.equal(response.status, 200);
    assert.equal((await response.json()).tarea.estado, 'completada');
    assert.equal(db.query("SELECT status FROM tasks WHERE id='TSK-0001'")[0].status, 'completada');
  } finally {
    db.close();
  }
});

test('un miembro no actualiza tareas ajenas ni otros campos', async () => {
  const db = seed();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-integrante');
    const ajena = await call(actualizarTarea, request('PATCH', '/api/equipos/eq-operaciones/tareas/TSK-0002', { estado: 'completada' }, { cookie }), env, { equipo: 'eq-operaciones', tarea: 'TSK-0002' });
    assert.equal(ajena.status, 403);
    const otroCampo = await call(actualizarTarea, request('PATCH', '/api/equipos/eq-operaciones/tareas/TSK-0001', { titulo: 'Nuevo título' }, { cookie }), env, { equipo: 'eq-operaciones', tarea: 'TSK-0001' });
    assert.equal(otroCampo.status, 403);
    assert.equal(db.query("SELECT title FROM tasks WHERE id='TSK-0001'")[0].title, 'Revisar el presupuesto de imprenta');
    assert.equal(db.query("SELECT status FROM tasks WHERE id='TSK-0002'")[0].status, 'pendiente');
  } finally {
    db.close();
  }
});

test('la coordinación reasigna y ajusta la prioridad', async () => {
  const db = seed();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    const response = await call(actualizarTarea, request('PATCH', '/api/equipos/eq-operaciones/tareas/TSK-0001', {
      responsable: 'usr-valentina',
      prioridad: 'baja',
      vencimiento: '2026-11-01'
    }, { cookie }), env, { equipo: 'eq-operaciones', tarea: 'TSK-0001' });
    assert.equal(response.status, 200);
    const tarea = (await response.json()).tarea;
    assert.equal(tarea.responsable.id, 'usr-valentina');
    assert.equal(tarea.prioridad, 'baja');
    assert.equal(tarea.vencimiento, '2026-11-01');
  } finally {
    db.close();
  }
});

test('un estado inválido se rechaza y la tarea no cambia', async () => {
  const db = seed();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-integrante');
    const response = await call(actualizarTarea, request('PATCH', '/api/equipos/eq-operaciones/tareas/TSK-0001', { estado: 'inventado' }, { cookie }), env, { equipo: 'eq-operaciones', tarea: 'TSK-0001' });
    assert.equal(response.status, 400);
    assert.equal(db.query("SELECT status FROM tasks WHERE id='TSK-0001'")[0].status, 'en curso');
  } finally {
    db.close();
  }
});

test('la creación rechaza datos inválidos sin tocar lo almacenado', async () => {
  const db = seed();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    const before = JSON.stringify(db.query('SELECT * FROM tasks ORDER BY id'));
    const cases = [
      { titulo: 'Prioridad inválida', body: { titulo: 'Tarea', prioridad: 'urgente' } },
      { titulo: 'Fecha inexistente', body: { titulo: 'Tarea', vencimiento: '2026-02-30' } },
      { titulo: 'Sin título', body: { prioridad: 'alta' } },
      { titulo: 'Campo desconocido', body: { titulo: 'Tarea', estado: 'completada' } },
      { titulo: 'Equipo ajeno', body: { titulo: 'Tarea', team_id: 'eq-privado' } }
    ];
    for (const item of cases) {
      const response = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', item.body, { cookie }), env, { equipo: 'eq-operaciones' });
      assert.equal(response.status, 400, `${item.titulo} respondió ${response.status}`);
    }
    assert.equal(JSON.stringify(db.query('SELECT * FROM tasks ORDER BY id')), before, 'Las tareas almacenadas cambiaron');
  } finally {
    db.close();
  }
});

test('quitar una membresía revoca sus tareas y sus avisos, sin tocar otras personas ni equipos', async (t) => {
  const db = seed();
  t.after(() => db.close());
  const admin = await sessionFor(db, 'usr-valentina');
  const member = await sessionFor(db, 'usr-integrante');
  const equipo = 'eq-operaciones';
  const path = `/api/equipos/${equipo}`;
  const created = await call(crearTarea, request('POST', `${path}/tareas`, {
    titulo: 'Tarea asignada', responsable: 'usr-integrante'
  }, { cookie: admin.cookie }), admin.env, { equipo });
  assert.equal(created.status, 201);
  const { tarea } = await created.json();
  assert.deepEqual(tarea.responsable, { id: 'usr-integrante', nombre: 'Integrante Norte' });
  const listTasks = async session => call(listarTareas, request('GET', `${path}/tareas`, undefined, { cookie: session.cookie }), session.env, { equipo });
  const listNotices = async () => (await call(listarAvisos, request('GET', '/api/avisos', undefined, { cookie: member.cookie }), member.env)).json();
  const { avisos } = await listNotices();
  assert.equal(avisos.length, 1);
  assert.equal(avisos[0].taskId, tarea.id);
  const before = (await (await listTasks(admin)).json()).tareas;

  const removed = await call(quitarIntegrante, request('DELETE', `${path}/integrantes`, { id: 'usr-integrante' }, { cookie: admin.cookie }), admin.env, { equipo });
  assert.equal(removed.status, 200);
  assert.deepEqual(await removed.json(), { ok: true });
  const inaccessible = await listTasks(member);
  assert.equal(inaccessible.status, 404);
  assert.deepEqual(await inaccessible.json(), { ok: false, error: 'Equipo no encontrado.' });
  assert.deepEqual(await listNotices(), { ok: true, avisos: [] });
  const notice = await call(marcarAvisoLeido, request('POST', `/api/avisos/${avisos[0].id}/leido`, {}, { cookie: member.cookie }), member.env, { aviso: avisos[0].id });
  assert.equal(notice.status, 404);
  assert.deepEqual(await notice.json(), { ok: false, error: 'Aviso no encontrado.' });
  assert.deepEqual((await (await listTasks(admin)).json()).tareas,
    before.map(task => task.responsable?.id === 'usr-integrante' ? { ...task, responsable: null } : task));
});

test('la coordinación crea una tarea sin responsable', async () => {
  const db = seed();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    for (const [caso, body] of [
      ['sin campo responsable', { titulo: 'Sin responsable' }],
      ['responsable vacío', { titulo: 'Responsable vacío', responsable: '' }]
    ]) {
      const response = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', body, { cookie }), env, { equipo: 'eq-operaciones' });
      assert.equal(response.status, 201, caso);
      const tarea = (await response.json()).tarea;
      assert.equal(tarea.responsable, null, caso);
    }
    assert.equal(db.query('SELECT COUNT(*) AS total FROM notices')[0].total, 0, 'sin responsable no hay aviso');
  } finally {
    db.close();
  }
});

test('la coordinación elimina una tarea en cualquier estado y sus avisos; el resto queda igual', async () => {
  const db = seed();
  try {
    const admin = await sessionFor(db, 'usr-valentina');
    const member = await sessionFor(db, 'usr-integrante');
    for (const estado of ['pendiente', 'en curso', 'completada', 'cancelada']) {
      const created = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', {
        titulo: `Tarea en ${estado}`, responsable: 'usr-integrante'
      }, { cookie: admin.cookie }), admin.env, { equipo: 'eq-operaciones' });
      assert.equal(created.status, 201);
      const tarea = (await created.json()).tarea;
      if (estado !== 'pendiente') {
        const moved = await call(actualizarTarea, request('PATCH', `/api/equipos/eq-operaciones/tareas/${tarea.id}`, { estado }, { cookie: member.cookie }), member.env, { equipo: 'eq-operaciones', tarea: tarea.id });
        assert.equal(moved.status, 200);
      }
      assert.equal(db.query(`SELECT COUNT(*) AS total FROM notices WHERE task_id = '${tarea.id}'`)[0].total, 1);

      const removed = await call(eliminarTarea, request('DELETE', `/api/equipos/eq-operaciones/tareas/${tarea.id}`, undefined, { cookie: admin.cookie }), admin.env, { equipo: 'eq-operaciones', tarea: tarea.id });
      assert.equal(removed.status, 200, estado);
      assert.deepEqual(await removed.json(), { ok: true });
      assert.equal(db.query(`SELECT COUNT(*) AS total FROM tasks WHERE id = '${tarea.id}'`)[0].total, 0);
      assert.equal(db.query(`SELECT COUNT(*) AS total FROM notices WHERE task_id = '${tarea.id}'`)[0].total, 0, 'los avisos de la tarea se borran con ella');
    }
    assert.equal(db.query('SELECT COUNT(*) AS total FROM tasks')[0].total, 3, 'las demás tareas quedan');
  } finally {
    db.close();
  }
});

test('borrados de tareas rechazados dejan filas y avisos intactos', async () => {
  const db = seed();
  try {
    const admin = await sessionFor(db, 'usr-valentina');
    const member = await sessionFor(db, 'usr-integrante');
    const created = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', { titulo: 'Tarea con aviso', responsable: 'usr-integrante' }, { cookie: admin.cookie }), admin.env, { equipo: 'eq-operaciones' });
    const tarea = (await created.json()).tarea;
    const beforeTasks = JSON.stringify(db.query('SELECT * FROM tasks ORDER BY id'));
    const beforeNotices = JSON.stringify(db.query('SELECT * FROM notices ORDER BY id'));

    for (const [caso, session, params, status, error] of [
      ['integrante que no coordina', member, { equipo: 'eq-operaciones', tarea: tarea.id }, 403, 'Sólo la coordinación puede eliminar tareas.'],
      ['tarea de otro equipo', admin, { equipo: 'eq-operaciones', tarea: 'TSK-9999' }, 404, 'Tarea no encontrada.']
    ]) {
      const response = await call(eliminarTarea, request('DELETE', `/api/equipos/${params.equipo}/tareas/${params.tarea}`, undefined, { cookie: session.cookie }), session.env, params);
      assert.equal(response.status, status, caso);
      assert.deepEqual(await response.json(), { ok: false, error }, caso);
    }
    const anonymous = await call(eliminarTarea, request('DELETE', `/api/equipos/eq-operaciones/tareas/${tarea.id}`), admin.env, { equipo: 'eq-operaciones', tarea: tarea.id });
    assert.equal(anonymous.status, 401);
    assert.equal(JSON.stringify(db.query('SELECT * FROM tasks ORDER BY id')), beforeTasks, 'las tareas no cambiaron');
    assert.equal(JSON.stringify(db.query('SELECT * FROM notices ORDER BY id')), beforeNotices, 'los avisos no cambiaron');
  } finally {
    db.close();
  }
});

test('una edición rechazada deja la tarea y sus avisos intactos', async () => {
  const db = seed();
  try {
    const admin = await sessionFor(db, 'usr-valentina');
    const member = await sessionFor(db, 'usr-integrante');
    const created = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', { titulo: 'Tarea editable', responsable: 'usr-integrante' }, { cookie: admin.cookie }), admin.env, { equipo: 'eq-operaciones' });
    const tarea = (await created.json()).tarea;
    const beforeTasks = JSON.stringify(db.query('SELECT * FROM tasks ORDER BY id'));
    const beforeNotices = JSON.stringify(db.query('SELECT * FROM notices ORDER BY id'));
    for (const [caso, session, body, status] of [
      ['título vacío', admin, { titulo: '   ' }, 400],
      ['responsable ajeno', admin, { responsable: 'usr-otro' }, 400],
      ['campo desconocido', admin, { titular: 'x' }, 403],
      ['integrante editando', member, { titulo: 'Cambio ajeno' }, 403]
    ]) {
      const response = await call(actualizarTarea, request('PATCH', `/api/equipos/eq-operaciones/tareas/${tarea.id}`, body, { cookie: session.cookie }), session.env, { equipo: 'eq-operaciones', tarea: tarea.id });
      assert.equal(response.status, status, caso);
    }
    assert.equal(JSON.stringify(db.query('SELECT * FROM tasks ORDER BY id')), beforeTasks);
    assert.equal(JSON.stringify(db.query('SELECT * FROM notices ORDER BY id')), beforeNotices);
  } finally {
    db.close();
  }
});

test('una tarea de otro equipo no existe para este equipo', async () => {
  const db = seed();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    const response = await call(actualizarTarea, request('PATCH', '/api/equipos/eq-operaciones/tareas/TSK-9999', { estado: 'completada' }, { cookie }), env, { equipo: 'eq-operaciones', tarea: 'TSK-9999' });
    assert.equal(response.status, 404);
    assert.equal(db.query("SELECT status FROM tasks WHERE id='TSK-9999'")[0].status, 'pendiente');
  } finally {
    db.close();
  }
});
