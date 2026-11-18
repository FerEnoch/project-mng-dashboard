import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTestD1 } from '../tools/sqlite-d1.mjs';
import { listarAvisos, marcarAvisoLeido } from '../functions/_shared/avisos.mjs';
import { crearTarea, actualizarTarea } from '../functions/_shared/tareas.mjs';

const SCHEMA = ['0001_access.sql', '0002_tareas.sql', '0003_avisos.sql']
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

    const avisos = db.query('SELECT * FROM notices');
    assert.equal(avisos.length, 1, 'Debe existir un aviso para la persona asignada');
    assert.equal(avisos[0].user_id, 'usr-integrante');
    assert.equal(avisos[0].read_at, null);
    assert.equal(mail.calls.length, 1, 'Debe enviarse un email');
    const payload = JSON.parse(mail.calls[0].init.body);
    assert.deepEqual(payload.to, ['integrante@ejemplo.com']);
    assert.ok(payload.subject.includes('Confirmar la sala del cliente'));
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
