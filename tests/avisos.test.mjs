import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTestD1 } from '../tools/sqlite-d1.mjs';
import { listarAvisos, marcarAvisoLeido, eliminarAviso } from '../functions/_shared/avisos.mjs';
import { crearTarea, actualizarTarea, eliminarTarea } from '../functions/_shared/tareas.mjs';

const SCHEMA = ['0001_access.sql', '0002_tareas.sql', '0003_avisos.sql', '0004_equipos-bootstrap.sql', '0005_pending-task-assign.sql']
  .map((name) => readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'))
  .join('\n');
const ORIGIN = 'https://tablero.example';

function seed() {
  const db = createTestD1(SCHEMA);
  const now = new Date().toISOString();
  db.exec(`INSERT INTO teams (id,name,created_at) VALUES ('eq-operaciones','Operaciones de clientes','${now}')`);
  db.exec(`INSERT INTO teams (id,name,created_at) VALUES ('eq-privado','Equipo de otra organización','${now}')`);
  db.exec(`INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-valentina','valentina.ruiz@ejemplo.com','Valentina Ruiz',1,'${now}')`);
  db.exec(`INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-integrante','integrante@ejemplo.com','Integrante Norte',1,'${now}')`);
  db.exec(`INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-otro','otro@ejemplo.com','Otro Integrante',1,'${now}')`);
  db.exec(`INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-valentina','eq-operaciones','coordinador','${now}')`);
  db.exec(`INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-integrante','eq-operaciones','integrante','${now}')`);
  db.exec(`INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-otro','eq-privado','coordinador','${now}')`);
  return db;
}

function makeEnv(db, overrides = {}) {
  return { DB: db, APP_ORIGIN: ORIGIN, RESEND_API_KEY: 'clave', MAIL_FROM: 'Tablero <no-reply@ejemplo.com>', ...overrides };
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

async function sessionFor(db, userId) {
  const { createHash, randomBytes } = await import('node:crypto');
  const env = makeEnv(db);
  const token = randomBytes(32).toString('base64url');
  const now = new Date().toISOString();
  const expires = new Date(Date.now() + 3600_000).toISOString();
  db.exec(`INSERT INTO sessions (id,user_id,token_hash,created_at,expires_at,revoked_at) VALUES ('ses-${userId}-${randomBytes(4).toString('hex')}','${userId}','${createHash('sha256').update(token).digest('hex')}','${now}','${expires}',NULL)`);
  return { env, cookie: `__Host-board_session=${token}` };
}

function captureMail() {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

test('asignar una tarea genera un aviso y un email para el responsable', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    const response = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', {
      titulo: 'Confirmar la sala del cliente',
      responsable: 'usr-integrante'
    }, { cookie }), env, { equipo: 'eq-operaciones' });
    assert.equal(response.status, 201);
    const tarea = (await response.json()).tarea;

    const avisos = db.query('SELECT * FROM notices');
    assert.equal(avisos.length, 1, 'Debe existir un aviso para la persona asignada');
    assert.equal(avisos[0].user_id, 'usr-integrante');
    assert.equal(avisos[0].read_at, null);
    assert.equal(avisos[0].title, 'Te asignaron la tarea Confirmar la sala del cliente', 'el aviso se dirige por el título');
    assert.ok(!avisos[0].title.includes(tarea.id), 'el aviso no usa el identificador de la tarea');
    assert.equal(mail.calls.length, 1, 'Debe enviarse un email');
    const payload = JSON.parse(mail.calls[0].init.body);
    assert.deepEqual(payload.to, ['integrante@ejemplo.com']);
    assert.ok(payload.subject.includes('Confirmar la sala del cliente'));
    assert.ok(payload.text.includes('Confirmar la sala del cliente'), 'el email nombra el título');
    assert.ok(!payload.text.includes(tarea.id), 'el email no menciona el identificador');
  } finally {
    mail.restore();
    db.close();
  }
});

test('reasignar genera un aviso para la nueva persona y no para la anterior', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    const created = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', {
      titulo: 'Tarea reasignable',
      responsable: 'usr-integrante'
    }, { cookie }), env, { equipo: 'eq-operaciones' });
    const tarea = (await created.json()).tarea;
    const avisos = db.query('SELECT * FROM notices');
    assert.equal(avisos.length, 1);

    const updated = await call(actualizarTarea, request('PATCH', `/api/equipos/eq-operaciones/tareas/${tarea.id}`, {
      responsable: 'usr-valentina'
    }, { cookie }), env, { equipo: 'eq-operaciones', tarea: tarea.id });
    assert.equal(updated.status, 200);
    const despues = db.query('SELECT * FROM notices');
    assert.equal(despues.length, 1, 'La persona que recibe la tarea no recibe un aviso propio');
    assert.equal(mail.calls.length, 1, 'No se envía email a quien se asigna a sí mismo');
  } finally {
    mail.restore();
    db.close();
  }
});

test('cada persona ve sólo sus avisos y puede marcarlos como leídos', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', {
      titulo: 'Tarea para el integrable',
      responsable: 'usr-integrante'
    }, { cookie }), env, { equipo: 'eq-operaciones' });

    const delIntegrante = await sessionFor(db, 'usr-integrante');
    const listado = await call(listarAvisos, request('GET', '/api/avisos', undefined, { cookie: delIntegrante.cookie }), delIntegrante.env);
    assert.equal(listado.status, 200);
    const avisos = (await listado.json()).avisos;
    assert.equal(avisos.length, 1);
    assert.equal(avisos[0].leido, false);

    const otros = await call(listarAvisos, request('GET', '/api/avisos', undefined, { cookie }), env);
    assert.equal((await otros.json()).avisos.length, 0, 'Cada persona ve sólo sus avisos');

    const leido = await call(marcarAvisoLeido, request('POST', `/api/avisos/${avisos[0].id}/leido`, {}, { cookie: delIntegrante.cookie }), delIntegrante.env, { aviso: avisos[0].id });
    assert.equal(leido.status, 200);
    assert.notEqual(db.query('SELECT read_at FROM notices')[0].read_at, null);

    const ajeno = await call(marcarAvisoLeido, request('POST', `/api/avisos/${avisos[0].id}/leido`, {}, { cookie }), env, { aviso: avisos[0].id });
    assert.equal(ajeno.status, 404, 'Nadie puede marcar un aviso que no es suyo');
  } finally {
    mail.restore();
    db.close();
  }
});

test('reasignar a otra persona genera un aviso y un email para ella', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    const created = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', {
      titulo: 'Tarea que cambia de manos',
      responsable: 'usr-integrante'
    }, { cookie }), env, { equipo: 'eq-operaciones' });
    const tarea = (await created.json()).tarea;
    assert.equal(db.query('SELECT * FROM notices WHERE user_id = \'usr-integrante\'').length, 1);
    const before = db.query('SELECT * FROM notices WHERE user_id = \'usr-valentina\'').length;

    db.exec("INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-segundo','segundo@ejemplo.com','Segundo Norte',1,'2026-10-01T09:00:00.000Z')");
    db.exec("INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-segundo','eq-operaciones','integrante','2026-10-01T09:00:00.000Z')");
    const updated = await call(actualizarTarea, request('PATCH', `/api/equipos/eq-operaciones/tareas/${tarea.id}`, {
      responsable: 'usr-segundo'
    }, { cookie }), env, { equipo: 'eq-operaciones', tarea: tarea.id });
    assert.equal(updated.status, 200);
    const paraSegundo = db.query('SELECT * FROM notices WHERE user_id = \'usr-segundo\'');
    assert.equal(paraSegundo.length, 1, 'La nueva responsable debe recibir un aviso');
    assert.equal(db.query('SELECT * FROM notices WHERE user_id = \'usr-valentina\'').length, before, 'La coordinación no recibe aviso propio');
    const payload = JSON.parse(mail.calls[mail.calls.length - 1].init.body);
    assert.deepEqual(payload.to, ['segundo@ejemplo.com']);
  } finally {
    mail.restore();
    db.close();
  }
});

test('un identificador hostil no marca avisos ajenos', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', {
      titulo: 'Tarea con aviso',
      responsable: 'usr-integrante'
    }, { cookie }), env, { equipo: 'eq-operaciones' });
    const real = db.query('SELECT id, read_at FROM notices')[0];
    for (const hostile of ["' OR '1'='1", '%', '../', 'AVS-XXXX']) {
      const response = await call(marcarAvisoLeido, request('POST', `/api/avisos/${encodeURIComponent(hostile)}/leido`, {}, { cookie }), env, { aviso: hostile });
      assert.equal(response.status, 404, `El identificador hostil respondió ${response.status}: ${hostile}`);
    }
    assert.equal(db.query('SELECT read_at FROM notices')[0].read_at, real.read_at);
  } finally {
    mail.restore();
    db.close();
  }
});

test('la coordinación edita una tarea y el responsable recibe un aviso y un email de edición', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    const created = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', {
      titulo: 'Guía de bienvenida', responsable: 'usr-integrante'
    }, { cookie }), env, { equipo: 'eq-operaciones' });
    const tarea = (await created.json()).tarea;

    const updated = await call(actualizarTarea, request('PATCH', `/api/equipos/eq-operaciones/tareas/${tarea.id}`, {
      titulo: 'Guía de bienvenida revisada', prioridad: 'alta'
    }, { cookie }), env, { equipo: 'eq-operaciones', tarea: tarea.id });
    assert.equal(updated.status, 200);

    const edicion = db.query("SELECT * FROM notices WHERE kind = 'edicion'");
    assert.equal(edicion.length, 1, 'la edición genera su propio aviso');
    assert.equal(edicion[0].user_id, 'usr-integrante');
    assert.equal(edicion[0].task_id, tarea.id);
    assert.equal(edicion[0].title, 'Editaron la tarea Guía de bienvenida revisada', 'el aviso de edición se dirige por el título');
    assert.equal(edicion[0].read_at, null);
    assert.equal(db.query("SELECT COUNT(*) AS total FROM notices WHERE kind = 'asignacion'")[0].total, 1, 'la asignación original no se duplica');

    assert.equal(mail.calls.length, 2, 'la edición envía su propio email');
    const payload = JSON.parse(mail.calls[1].init.body);
    assert.deepEqual(payload.to, ['integrante@ejemplo.com']);
    assert.ok(payload.subject.includes('Guía de bienvenida revisada'));
    assert.ok(!payload.subject.includes(tarea.id), 'el asunto no usa el identificador');
    assert.ok(!payload.text.includes('te asignaron'), 'no reusa el texto de asignación');
    assert.ok(payload.text.includes('editaron'), 'informa la edición');
    assert.ok(payload.text.includes('Guía de bienvenida revisada'), 'el email nombra el título');
    assert.ok(!payload.text.includes(tarea.id), 'el email no menciona el identificador');
  } finally {
    mail.restore();
    db.close();
  }
});

test('la coordinación que sólo cambia el estado no genera aviso ni email', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    const created = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', {
      titulo: 'Tarea que se cierra desde coordinación', responsable: 'usr-integrante'
    }, { cookie }), env, { equipo: 'eq-operaciones' });
    const tarea = (await created.json()).tarea;

    const updated = await call(actualizarTarea, request('PATCH', `/api/equipos/eq-operaciones/tareas/${tarea.id}`, {
      estado: 'completada'
    }, { cookie }), env, { equipo: 'eq-operaciones', tarea: tarea.id });
    assert.equal(updated.status, 200);
    assert.equal((await updated.json()).tarea.estado, 'completada');
    assert.equal(db.query("SELECT COUNT(*) AS total FROM notices WHERE kind = 'edicion'")[0].total, 0, 'un cambio de sólo estado no genera aviso de edición');
    assert.equal(db.query('SELECT COUNT(*) AS total FROM notices')[0].total, 1, 'sólo queda el aviso de asignación original');
    assert.equal(mail.calls.length, 1, 'no se envía email de edición');
  } finally {
    mail.restore();
    db.close();
  }
});

test('una edición sin cambios de contenido no genera aviso ni email', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    const created = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', {
      titulo: 'Guía sin cambios', descripcion: 'Texto que queda igual', prioridad: 'media', vencimiento: '2026-11-01', responsable: 'usr-integrante'
    }, { cookie }), env, { equipo: 'eq-operaciones' });
    const tarea = (await created.json()).tarea;
    const before = JSON.stringify(db.query('SELECT * FROM notices ORDER BY id'));

    const updated = await call(actualizarTarea, request('PATCH', `/api/equipos/eq-operaciones/tareas/${tarea.id}`, {
      titulo: 'Guía sin cambios', descripcion: 'Texto que queda igual', prioridad: 'media', vencimiento: '2026-11-01'
    }, { cookie }), env, { equipo: 'eq-operaciones', tarea: tarea.id });
    assert.equal(updated.status, 200);
    assert.equal(JSON.stringify(db.query('SELECT * FROM notices ORDER BY id')), before, 'un PATCH sin cambios de contenido no agrega avisos');
    assert.equal(mail.calls.length, 1, 'no se envía email de edición');
  } finally {
    mail.restore();
    db.close();
  }
});

test('una edición que cambia de responsable sigue el flujo de reasignación', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    const created = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', {
      titulo: 'Tarea que cambia de manos', responsable: 'usr-integrante'
    }, { cookie }), env, { equipo: 'eq-operaciones' });
    const tarea = (await created.json()).tarea;
    db.exec("INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-segundo','segundo@ejemplo.com','Segundo Norte',1,'2026-10-01T09:00:00.000Z')");
    db.exec("INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-segundo','eq-operaciones','integrante','2026-10-01T09:00:00.000Z')");
    const updated = await call(actualizarTarea, request('PATCH', `/api/equipos/eq-operaciones/tareas/${tarea.id}`, {
      responsable: 'usr-segundo', titulo: 'Tarea que cambia de manos (editada)'
    }, { cookie }), env, { equipo: 'eq-operaciones', tarea: tarea.id });
    assert.equal(updated.status, 200);
    assert.equal(db.query("SELECT COUNT(*) AS total FROM notices WHERE kind = 'asignacion' AND user_id = 'usr-segundo'")[0].total, 1, 'la nueva responsable recibe el aviso de asignación');
    assert.equal(db.query("SELECT COUNT(*) AS total FROM notices WHERE kind = 'edicion'")[0].total, 0, 'el cambio de responsable no genera aviso de edición');
    const payload = JSON.parse(mail.calls.at(-1).init.body);
    assert.deepEqual(payload.to, ['segundo@ejemplo.com']);
    assert.ok(payload.subject.includes('asignaron'), 'usa el email de asignación');
  } finally {
    mail.restore();
    db.close();
  }
});

test('eliminar una tarea con responsable le avisa por mail, sin link', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const now = new Date().toISOString();
    db.exec(`INSERT INTO tasks (id,team_id,title,description,status,priority,assignee_id,created_by,due_date,created_at,updated_at) VALUES ('TSK-BORRAME','eq-operaciones','Preparar la reunión mensual','','pendiente','media','usr-integrante','usr-valentina',NULL,'${now}','${now}')`);
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    const removed = await call(eliminarTarea, request('DELETE', '/api/equipos/eq-operaciones/tareas/TSK-BORRAME', undefined, { cookie }), env, { equipo: 'eq-operaciones', tarea: 'TSK-BORRAME' });
    assert.equal(removed.status, 200);
    assert.deepEqual(await removed.json(), { ok: true });
    assert.equal(mail.calls.length, 1, 'se envía un único email de eliminación');
    const payload = JSON.parse(mail.calls[0].init.body);
    assert.deepEqual(payload.to, ['integrante@ejemplo.com'], 'va a quien tenía la tarea');
    assert.ok(payload.subject.includes('Eliminaron tu tarea'), 'el asunto informa la eliminación');
    assert.ok(payload.subject.includes('Preparar la reunión mensual'), 'el asunto usa el título');
    assert.ok(payload.text.includes('eliminaron'), 'el email informa la eliminación');
    assert.ok(!payload.text.includes('TSK-BORRAME'), 'el email no se dirige por el identificador');
    assert.ok(!payload.text.includes(ORIGIN), 'sin link: la tarea ya no existe');
    assert.equal(db.query("SELECT COUNT(*) AS total FROM tasks WHERE id = 'TSK-BORRAME'")[0].total, 0);
  } finally {
    mail.restore();
    db.close();
  }
});

test('eliminar una tarea sin responsable o propia no envía mail', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const now = new Date().toISOString();
    db.exec(`INSERT INTO tasks (id,team_id,title,description,status,priority,assignee_id,created_by,due_date,created_at,updated_at) VALUES ('TSK-LIBRE','eq-operaciones','Tarea sin responsable','','pendiente','media',NULL,'usr-valentina',NULL,'${now}','${now}')`);
    db.exec(`INSERT INTO tasks (id,team_id,title,description,status,priority,assignee_id,created_by,due_date,created_at,updated_at) VALUES ('TSK-PROPIA','eq-operaciones','Tarea propia de la coordinación','','pendiente','media','usr-valentina','usr-valentina',NULL,'${now}','${now}')`);
    const { env, cookie } = await sessionFor(db, 'usr-valentina');
    for (const id of ['TSK-LIBRE', 'TSK-PROPIA']) {
      const removed = await call(eliminarTarea, request('DELETE', `/api/equipos/eq-operaciones/tareas/${id}`, undefined, { cookie }), env, { equipo: 'eq-operaciones', tarea: id });
      assert.equal(removed.status, 200, id);
    }
    assert.equal(mail.calls.length, 0, 'ni la tarea sin responsable ni la propia generan email');
  } finally {
    mail.restore();
    db.close();
  }
});

test('borrados rechazados no envían mail y dejan la tarea intacta', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const now = new Date().toISOString();
    db.exec(`INSERT INTO tasks (id,team_id,title,description,status,priority,assignee_id,created_by,due_date,created_at,updated_at) VALUES ('TSK-INTACTA','eq-operaciones','Tarea que nadie borró aún','','pendiente','media','usr-integrante','usr-valentina',NULL,'${now}','${now}')`);
    const admin = await sessionFor(db, 'usr-valentina');
    const member = await sessionFor(db, 'usr-integrante');
    const forbidden = await call(eliminarTarea, request('DELETE', '/api/equipos/eq-operaciones/tareas/TSK-INTACTA', undefined, { cookie: member.cookie }), member.env, { equipo: 'eq-operaciones', tarea: 'TSK-INTACTA' });
    assert.equal(forbidden.status, 403);
    const ajena = await call(eliminarTarea, request('DELETE', '/api/equipos/eq-operaciones/tareas/TSK-INEXISTENTE', undefined, { cookie: admin.cookie }), admin.env, { equipo: 'eq-operaciones', tarea: 'TSK-INEXISTENTE' });
    assert.equal(ajena.status, 404);
    assert.equal(mail.calls.length, 0, 'ningún borrado rechazado envía email');
    assert.equal(db.query("SELECT COUNT(*) AS total FROM tasks WHERE id = 'TSK-INTACTA'")[0].total, 1, 'la tarea sigue en el tablero');
  } finally {
    mail.restore();
    db.close();
  }
});

test('el responsable que actualiza su estado no genera aviso ni email', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const admin = await sessionFor(db, 'usr-valentina');
    const created = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', { titulo: 'Tarea propia', responsable: 'usr-integrante' }, { cookie: admin.cookie }), admin.env, { equipo: 'eq-operaciones' });
    const tarea = (await created.json()).tarea;
    const member = await sessionFor(db, 'usr-integrante');
    const before = db.query('SELECT COUNT(*) AS total FROM notices')[0].total;
    const updated = await call(actualizarTarea, request('PATCH', `/api/equipos/eq-operaciones/tareas/${tarea.id}`, { estado: 'completada' }, { cookie: member.cookie }), member.env, { equipo: 'eq-operaciones', tarea: tarea.id });
    assert.equal(updated.status, 200);
    assert.equal(db.query('SELECT COUNT(*) AS total FROM notices')[0].total, before);
    assert.equal(mail.calls.length, 1, 'sólo el email de asignación original');
  } finally {
    mail.restore();
    db.close();
  }
});

test('abrir un aviso lo elimina; la bandeja sólo muestra los no vistos', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const admin = await sessionFor(db, 'usr-valentina');
    for (const titulo of ['Primera tarea', 'Segunda tarea']) {
      const created = await call(crearTarea, request('POST', '/api/equipos/eq-operaciones/tareas', { titulo, responsable: 'usr-integrante' }, { cookie: admin.cookie }), admin.env, { equipo: 'eq-operaciones' });
      assert.equal(created.status, 201);
    }
    const member = await sessionFor(db, 'usr-integrante');
    const bandeja = async () => (await call(listarAvisos, request('GET', '/api/avisos', undefined, { cookie: member.cookie }), member.env)).json();
    let { avisos } = await bandeja();
    assert.equal(avisos.length, 2);
    assert.ok(avisos.every((aviso) => !aviso.leido));
    const abierto = avisos[0].id;

    const removed = await call(eliminarAviso, request('DELETE', `/api/avisos/${abierto}`, undefined, { cookie: member.cookie }), member.env, { aviso: abierto });
    assert.equal(removed.status, 200);
    assert.deepEqual(await removed.json(), { ok: true });
    assert.equal(db.query('SELECT COUNT(*) AS total FROM notices')[0].total, 1);
    ({ avisos } = await bandeja());
    assert.equal(avisos.length, 1);

    const ajeno = await call(eliminarAviso, request('DELETE', `/api/avisos/${avisos[0].id}`, undefined, { cookie: admin.cookie }), admin.env, { aviso: avisos[0].id });
    assert.equal(ajeno.status, 404, 'nadie elimina un aviso ajeno');
    const anonimo = await call(eliminarAviso, request('DELETE', `/api/avisos/${avisos[0].id}`), member.env, { aviso: avisos[0].id });
    assert.equal(anonimo.status, 401);
    const cruzado = await call(eliminarAviso, request('DELETE', `/api/avisos/${avisos[0].id}`, undefined, { cookie: member.cookie, origin: 'https://otro.example' }), member.env, { aviso: avisos[0].id });
    assert.equal(cruzado.status, 403);

    // Compatibilidad: marcar leído sigue funcionando y saca el aviso de la bandeja.
    const leido = await call(marcarAvisoLeido, request('POST', `/api/avisos/${avisos[0].id}/leido`, {}, { cookie: member.cookie }), member.env, { aviso: avisos[0].id });
    assert.equal(leido.status, 200);
    assert.notEqual(db.query('SELECT read_at FROM notices')[0].read_at, null);
    assert.deepEqual(await bandeja(), { ok: true, avisos: [] }, 'la bandeja sólo muestra los no vistos');

    for (const hostile of ["' OR '1'='1", '%', '../', 'AVS-XXXX']) {
      const response = await call(eliminarAviso, request('DELETE', `/api/avisos/${encodeURIComponent(hostile)}`, undefined, { cookie: member.cookie }), member.env, { aviso: hostile });
      assert.equal(response.status, 404, `El identificador hostil respondió ${response.status}: ${hostile}`);
    }
    assert.equal(db.query('SELECT COUNT(*) AS total FROM notices')[0].total, 1, 'el aviso leído sigue almacenado');
  } finally {
    mail.restore();
    db.close();
  }
});

test('sin sesión los avisos no se pueden leer', async () => {
  const db = seed();
  try {
    const { env } = await sessionFor(db, 'usr-valentina');
    const response = await call(listarAvisos, request('GET', '/api/avisos'), env);
    assert.equal(response.status, 401);
  } finally {
    db.close();
  }
});
