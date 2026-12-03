import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createTestD1 } from '../tools/sqlite-d1.mjs';
import { onRequestPost as solicitar } from '../functions/api/acceso/solicitar.js';
import { onRequestPost as confirmar } from '../functions/api/acceso/confirmar.js';
import { onRequestPost as salir } from '../functions/api/acceso/salir.js';
import { listarTareas, crearTarea, actualizarTarea } from '../functions/_shared/tareas.mjs';
import { listarAvisos } from '../functions/_shared/avisos.mjs';
import { listarEquipos, verEquipo } from '../functions/_shared/equipos.mjs';
import * as equiposRoute from '../functions/api/equipos/index.js';
import * as rosterRoute from '../functions/api/equipos/[equipo]/integrantes.js';

const SCHEMA = ['0001_access.sql', '0002_tareas.sql', '0003_avisos.sql', '0004_equipos-bootstrap.sql', '0005_pending-task-assign.sql']
  .map(name => readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8')).join('\n');
const ORIGIN = 'https://tablero.example';
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

function seed() {
  const db = createTestD1(SCHEMA);
  const now = new Date().toISOString();
  db.exec(`INSERT INTO teams (id,name,created_at) VALUES ('eq-operaciones','Operaciones de clientes','${now}')`);
  db.exec(`INSERT INTO teams (id,name,created_at) VALUES ('eq-rrhh','Recursos humanos','${now}')`);
  db.exec(`INSERT INTO teams (id,name,created_at) VALUES ('eq-privado','Equipo de otro organización','${now}')`);
  db.exec(`INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-valentina','valentina.ruiz@ejemplo.com','Valentina Ruiz',1,'${now}')`);
  db.exec(`INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-otro','otro@ejemplo.com','Otro Integrante',1,'${now}')`);
  db.exec(`INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-solo','sin.equipo@ejemplo.com','Sin Equipo',1,'${now}')`);
  db.exec(`INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-valentina','eq-operaciones','coordinador','${now}')`);
  db.exec(`INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-valentina','eq-rrhh','integrante','${now}')`);
  db.exec(`INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-otro','eq-privado','coordinador','${now}')`);
  return db;
}

function makeEnv(db, overrides = {}) {
  return {
    DB: db,
    APP_ORIGIN: ORIGIN,
    RESEND_API_KEY: 'clave-de-prueba',
    MAIL_FROM: 'Tablero <no-reply@ejemplo.com>',
    ...overrides
  };
}

function postRequest(path, body, extraHeaders = {}) {
  return new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: ORIGIN, ...extraHeaders },
    body: JSON.stringify(body)
  });
}

function getRequest(path, extraHeaders = {}) {
  return new Request(`${ORIGIN}${path}`, { headers: { origin: ORIGIN, ...extraHeaders } });
}

async function call(handler, request, env, params = {}) {
  const pending = [];
  const response = await handler({ request, env, waitUntil: (promise) => pending.push(promise), params });
  await Promise.allSettled(pending);
  return response;
}

function captureMail() {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return new Response(JSON.stringify({ id: 'email_1' }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  };
  return { calls, restore: () => { globalThis.fetch = original; } };
}

function tokenFromCall(call) {
  const body = JSON.parse(call.init.body);
  const match = body.text.match(/#token=([A-Za-z0-9_-]+)/);
  return match ? match[1] : null;
}

async function signIn(env, mail, email) {
  const before = mail.calls.length;
  await call(solicitar, postRequest('/api/acceso/solicitar', { email }), env);
  assert.equal(mail.calls.length, before + 1);
  const login = await call(confirmar, postRequest('/api/acceso/confirmar', { token: tokenFromCall(mail.calls.at(-1)) }), env);
  assert.equal(login.status, 200);
  return login.headers.get('set-cookie').split(';')[0];
}

const readTeams = async (env, cookie) => (await call(listarEquipos, getRequest('/api/equipos', { cookie }), env)).json();

function roster(env, equipo) {
  const path = `/api/equipos/${equipo}/integrantes`;
  const handlers = { GET: rosterRoute.onRequestGet, POST: rosterRoute.onRequestPost, PATCH: rosterRoute.onRequestPatch, DELETE: rosterRoute.onRequestDelete };
  return (method, cookie, body) => {
    assert.equal(typeof handlers[method], 'function', `la nómina admite ${method}`);
    return call(handlers[method], new Request(`${ORIGIN}${path}`, {
      method,
      headers: { cookie, origin: ORIGIN, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    }), env, { equipo });
  };
}

async function expectResponse(response, status, payload) {
  assert.equal(response.status, status);
  assert.deepEqual(await response.json(), payload);
  assert.equal(response.headers.get('set-cookie'), null);
}

test('un email desconocido verifica su identidad y crea un equipo propio sólo después de entrar', async (t) => {
  const db = seed();
  const mail = captureMail();
  t.after(() => { mail.restore(); db.close(); });
  const env = makeEnv(db);
  const email = 'persona.nueva@ejemplo.com';
  const path = '/api/acceso/solicitar';
  const ordinary = await call(solicitar, postRequest(path, { email }), env);
  await expectResponse(ordinary, 202, { ok: true, mensaje: 'Si esa dirección está invitada, te enviamos un enlace de acceso. Revisá tu correo.' });
  assert.equal(mail.calls.length, 0);
  await expectResponse(await call(solicitar, postRequest(path, { email: ' PERSONA.NUEVA@ejemplo.com ', crear: true }), env), 202, {
    ok: true, mensaje: 'Si el correo puede recibir un enlace de acceso, te lo enviamos. Abrilo para crear tu equipo.'
  });
  assert.equal(mail.calls.length, 1);
  assert.deepEqual(JSON.parse(mail.calls[0].init.body).to, [email]);
  assert.equal(typeof equiposRoute.onRequestPost, 'function', 'el acceso permite crear un equipo');
  const create = (body, headers) => call(equiposRoute.onRequestPost, postRequest('/api/equipos', body, headers), env);
  const form = { nombre: ' Proyecto semilla ', nombreVisible: ' Persona Nueva ' };
  await expectResponse(await create(form), 401, { ok: false, error: 'Sesión inválida o vencida.' });
  const token = tokenFromCall(mail.calls[0]);
  const login = await call(confirmar, postRequest('/api/acceso/confirmar', { token }), env);
  assert.equal(login.status, 200);
  assert.deepEqual((await login.json()).equipos, []);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  await expectResponse(await call(confirmar, postRequest('/api/acceso/confirmar', { token }), env), 401,
    { ok: false, error: 'El enlace no es válido o ya fue usado.' });
  const created = await create(form, { cookie });
  assert.equal(created.status, 201);
  const { ok, equipo } = await created.json();
  assert.equal(ok, true);
  assert.deepEqual(equipo, { id: equipo.id, nombre: 'Proyecto semilla', rol: 'coordinador' });
  assert.match(equipo.id, /^[A-Za-z0-9_-]+$/);
  const session = await readTeams(env, cookie);
  assert.deepEqual(session, { ok: true, id: session.id, nombre: 'Persona Nueva', equipos: [equipo] });
  await expectResponse(await roster(env, equipo.id)('GET', cookie), 200, {
    ok: true, pendientes: [], integrantes: [{ id: session.id, nombre: 'Persona Nueva', rol: 'coordinador' }]
  });
});

test('crear equipo rechaza datos inválidos sin modificar perfil, equipos, nómina ni correo', async (t) => {
  const db = seed();
  const mail = captureMail();
  t.after(() => { mail.restore(); db.close(); });
  const env = makeEnv(db);
  const cookie = await signIn(env, mail, 'valentina.ruiz@ejemplo.com');
  const before = await readTeams(env, cookie);
  const leer = roster(env, 'eq-operaciones');
  const miembros = await (await leer('GET', cookie)).json();
  const valid = { nombre: 'Nuevo proyecto', nombreVisible: 'No debe cambiar' };
  assert.equal(typeof equiposRoute.onRequestPost, 'function', 'el acceso permite crear un equipo');
  for (const [body, status, error, headers] of [
    [{ ...valid, nombre: '  ' }, 400, 'Escribí un nombre de equipo de hasta 100 caracteres.'],
    [{ ...valid, nombre: 'x'.repeat(101) }, 400, 'Escribí un nombre de equipo de hasta 100 caracteres.'],
    [{ ...valid, nombreVisible: '' }, 400, 'Escribí un nombre visible de hasta 100 caracteres.'],
    [{ ...valid, rol: 'integrante' }, 400, 'Datos inválidos.'],
    [valid, 403, 'Origen no permitido.', { origin: 'https://otro.example' }]
  ]) {
    await expectResponse(await call(equiposRoute.onRequestPost, postRequest('/api/equipos', body, { cookie, ...headers }), env),
      status, { ok: false, error });
    assert.deepEqual(await readTeams(env, cookie), before);
    await expectResponse(await leer('GET', cookie), 200, miembros);
    assert.equal(mail.calls.length, 1, 'sólo se envió el enlace inicial');
  }
});

test('el rol de integrante no permite invitar, cambiar roles ni quitar integrantes', async (t) => {
  const db = seed();
  const mail = captureMail();
  t.after(() => { mail.restore(); db.close(); });
  const env = makeEnv(db);
  const cookie = await signIn(env, mail, 'valentina.ruiz@ejemplo.com');
  const manage = roster(env, 'eq-rrhh');
  const before = (await readTeams(env, cookie)).equipos;
  const expected = { ok: true, integrantes: [{ id: 'usr-valentina', nombre: 'Valentina Ruiz', rol: 'integrante' }] };
  for (const [method, body] of [
    ['POST', { email: 'otra@ejemplo.com', rol: 'coordinador' }],
    ['PATCH', { id: 'usr-valentina', rol: 'coordinador' }],
    ['DELETE', { id: 'usr-valentina' }]
  ]) {
    await expectResponse(await manage(method, cookie, body), 403, { ok: false, error: 'Sólo la coordinación puede gestionar integrantes.' });
    assert.deepEqual((await readTeams(env, cookie)).equipos, before);
    await expectResponse(await manage('GET', cookie), 200, expected);
    assert.equal(mail.calls.length, 1);
  }
  await call(solicitar, postRequest('/api/acceso/solicitar', { email: 'otra@ejemplo.com' }), env);
  assert.equal(mail.calls.length, 1, 'el intento rechazado no dejó una invitación habilitada');
});

test('la coordinación invita por email sin activar membresías y después puede cambiar o quitar roles', async (t) => {
  const db = seed();
  const mail = captureMail();
  t.after(() => { mail.restore(); db.close(); });
  const env = makeEnv(db);
  const admin = await signIn(env, mail, 'valentina.ruiz@ejemplo.com');
  const equipo = 'eq-operaciones';
  const manage = roster(env, equipo);
  const before = await (await manage('GET', admin)).json();
  for (const [email, rol, nombre] of [
    [' nueva@ejemplo.com ', 'coordinador', 'nueva'],
    ['colega@ejemplo.com', 'integrante', 'colega']
  ]) {
    const own = await (await manage('GET', admin)).json();
    const count = mail.calls.length;
    await expectResponse(await manage('POST', admin, { email, rol }), 202, { ok: true, mensaje: 'Invitación registrada. La persona tendrá acceso cuando confirme su enlace.' });
    assert.equal(mail.calls.length, count + 1);
    assert.deepEqual(JSON.parse(mail.calls.at(-1).init.body).to, [email.trim()]);
    const pending = await (await manage('GET', admin)).json();
    assert.deepEqual(pending.pendientes.map(({ email: pendingEmail, nombre: pendingNombre, rol: pendingRol }) => [pendingEmail, pendingNombre, pendingRol]),
      [[email.trim(), nombre, rol]], 'la invitación queda pendiente de confirmación para coordinación');
    const token = tokenFromCall(mail.calls.at(-1));
    const login = await call(confirmar, postRequest('/api/acceso/confirmar', { token }), env);
    assert.equal(login.status, 200);
    const cookie = login.headers.get('set-cookie').split(';')[0];
    const session = await readTeams(env, cookie);
    assert.deepEqual(session.equipos, [{ id: equipo, nombre: 'Operaciones de clientes', rol }]);
    const invited = { id: session.id, nombre, rol };
    assert.deepEqual((await (await manage('GET', cookie)).json()).integrantes.find(row => row.id === session.id), invited);
    await expectResponse(await manage('PATCH', admin, { id: invited.id, rol: 'integrante' }), 200, { ok: true });
    assert.equal((await readTeams(env, cookie)).equipos[0].rol, 'integrante');
    await expectResponse(await manage('DELETE', admin, { id: invited.id }), 200, { ok: true });
    assert.deepEqual((await readTeams(env, cookie)).equipos, []);
    await expectResponse(await manage('GET', cookie), 404, { ok: false, error: 'Equipo no encontrado.' });
    await expectResponse(await manage('GET', admin), 200, before);
  }
  for (const [method, body] of [['PATCH', { id: 'usr-valentina', rol: 'integrante' }], ['DELETE', { id: 'usr-valentina' }]]) {
    await expectResponse(await manage(method, admin, body), 409, { ok: false, error: 'El equipo debe conservar al menos una persona coordinadora.' });
    await expectResponse(await manage('GET', admin), 200, before);
  }
  for (const [method, body] of [['POST', { email: 'nadie@ejemplo.com', rol: 'coordinador' }],
    ['PATCH', { id: 'usr-otro', rol: 'integrante' }], ['DELETE', { id: 'usr-otro' }]]) {
    await expectResponse(await roster(env, 'eq-privado')(method, admin, body), 404, { ok: false, error: 'Equipo no encontrado.' });
  }
  assert.equal(mail.calls.length, 3);
});

test('una invitación con nombre y mensaje queda pendiente de confirmación sólo para coordinación', async (t) => {
  const db = seed();
  const mail = captureMail();
  t.after(() => { mail.restore(); db.close(); });
  const env = makeEnv(db);
  const admin = await signIn(env, mail, 'valentina.ruiz@ejemplo.com');
  const manage = roster(env, 'eq-operaciones');

  // Primera invitada: canjea su enlace y queda como integrante (vista sin coordinación).
  await expectResponse(await manage('POST', admin, { email: 'primera@ejemplo.com', rol: 'integrante' }), 202,
    { ok: true, mensaje: 'Invitación registrada. La persona tendrá acceso cuando confirme su enlace.' });
  const primera = await call(confirmar, postRequest('/api/acceso/confirmar', { token: tokenFromCall(mail.calls.at(-1)) }), env);
  assert.equal(primera.status, 200);
  const primeraCookie = primera.headers.get('set-cookie').split(';')[0];

  // Segunda invitación con nombre y mensaje: aceptada y visible como pendiente.
  await expectResponse(await manage('POST', admin, {
    email: 'segunda@ejemplo.com', rol: 'integrante', nombre: 'Segunda Persona', mensaje: 'Sumate al equipo esta semana.'
  }), 202, { ok: true, mensaje: 'Invitación registrada. La persona tendrá acceso cuando confirme su enlace.' });
  assert.equal(mail.calls.length, 3, 'se envió el enlace de la segunda invitación');
  const asAdmin = await (await manage('GET', admin)).json();
  assert.deepEqual(asAdmin.pendientes.map(({ email, nombre, rol }) => [email, nombre, rol]),
    [['segunda@ejemplo.com', 'Segunda Persona', 'integrante']], 'coordinación ve la pendiente con el nombre');
  const asMember = await (await manage('GET', primeraCookie)).json();
  assert.ok(!('pendientes' in asMember), 'la integrante no ve la nómina de pendientes');
  assert.ok(asMember.integrantes.some(row => row.nombre === 'Valentina Ruiz'));

  // El canje crea la membresía con el nombre de la invitación y vacía las pendientes.
  const login = await call(confirmar, postRequest('/api/acceso/confirmar', { token: tokenFromCall(mail.calls.at(-1)) }), env);
  assert.equal(login.status, 200);
  const after = await (await manage('GET', admin)).json();
  assert.deepEqual(after.pendientes, [], 'el canje consume la invitación');
  const joined = after.integrantes.find(row => row.nombre === 'Segunda Persona');
  assert.ok(joined && joined.rol === 'integrante', 'el nombre de la invitación se usa como nombre visible');
});

test('el correo de invitación lleva el mensaje del coordinador y el mismo enlace de 15 minutos', async (t) => {
  const db = seed();
  const mail = captureMail();
  t.after(() => { mail.restore(); db.close(); });
  const env = makeEnv(db);
  const admin = await signIn(env, mail, 'valentina.ruiz@ejemplo.com');
  const manage = roster(env, 'eq-operaciones');

  // PRESERVE: sin invitación de por medio, el correo de login queda byte-idéntico.
  const loginPayload = JSON.parse(mail.calls[0].init.body);
  assert.equal(loginPayload.subject, 'Tu acceso al tablero');
  assert.deepEqual(loginPayload.text.split('\n'), [
    'Hola,',
    '',
    'Entrá al tablero con este enlace. Vence en 15 minutos y se puede usar una sola vez.',
    '',
    `${ORIGIN}/acceso#token=${tokenFromCall(mail.calls[0])}`,
    '',
    'Si no pediste este acceso, ignorá este mensaje.'
  ]);

  // Invitar con mensaje: el correo de invitación lo lleva, junto a quien invita y el equipo.
  await expectResponse(await manage('POST', admin, {
    email: 'con-mensaje@ejemplo.com', rol: 'integrante', nombre: 'Con Mensaje',
    mensaje: '  Sumate a Operaciones: el viernes tenemos la reunión de kickoff.  '
  }), 202, { ok: true, mensaje: 'Invitación registrada. La persona tendrá acceso cuando confirme su enlace.' });
  const withMessage = JSON.parse(mail.calls.at(-1).init.body);
  assert.deepEqual(withMessage.to, ['con-mensaje@ejemplo.com']);
  assert.ok(withMessage.text.includes('Sumate a Operaciones: el viernes tenemos la reunión de kickoff.'),
    'el correo de invitación lleva el mensaje del coordinador');
  assert.ok(withMessage.text.includes('Valentina Ruiz'), 'el correo nombra a quien invita');
  assert.ok(withMessage.text.includes('Operaciones de clientes'), 'el correo nombra al equipo');
  assert.ok(withMessage.text.includes('Con Mensaje'), 'el correo saluda por el nombre de la invitación');

  // El enlace sigue siendo el #token= de 15 minutos, de un solo uso.
  const token = tokenFromCall(mail.calls.at(-1));
  assert.ok(token, 'el correo de invitación lleva un enlace con token');
  const challenge = db.query(
    `SELECT c.issued_at, c.expires_at FROM login_challenges c JOIN users u ON u.id = c.user_id WHERE u.email_normalized = 'con-mensaje@ejemplo.com'`
  )[0];
  assert.equal(new Date(challenge.expires_at) - new Date(challenge.issued_at), 15 * 60 * 1000, 'vence a los 15 minutos');
  const login = await call(confirmar, postRequest('/api/acceso/confirmar', { token }), env);
  assert.equal(login.status, 200);
  await expectResponse(await call(confirmar, postRequest('/api/acceso/confirmar', { token }), env), 401,
    { ok: false, error: 'El enlace no es válido o ya fue usado.' });

  // Invitar sin mensaje: el correo usa el texto estándar de invitación.
  await expectResponse(await manage('POST', admin, { email: 'sin-mensaje@ejemplo.com', rol: 'integrante' }), 202,
    { ok: true, mensaje: 'Invitación registrada. La persona tendrá acceso cuando confirme su enlace.' });
  const withoutMessage = JSON.parse(mail.calls.at(-1).init.body);
  assert.deepEqual(withoutMessage.to, ['sin-mensaje@ejemplo.com']);
  assert.ok(!withoutMessage.text.includes('Sumate a Operaciones'), 'sin mensaje no va ningún mensaje personal');
  assert.ok(withoutMessage.text.includes('Operaciones de clientes'), 'sigue siendo un correo de invitación');
  assert.ok(withoutMessage.text.includes('Confirmá tu acceso con el enlace de abajo para sumarte al equipo.'),
    'sin mensaje va el texto estándar de invitación');
});

test('reservas pendientes son privadas, se reclaman al canjear y una reasignación las invalida', async (t) => {
  const db = seed();
  const mail = captureMail();
  t.after(() => { mail.restore(); db.close(); });
  const env = makeEnv(db);
  const admin = await signIn(env, mail, 'valentina.ruiz@ejemplo.com');
  const equipo = 'eq-operaciones';
  const manage = roster(env, equipo);
  await manage('POST', admin, { email: 'testigo@ejemplo.com', rol: 'integrante' });
  const memberLogin = await call(confirmar, postRequest('/api/acceso/confirmar', { token: tokenFromCall(mail.calls.at(-1)) }), env);
  const member = memberLogin.headers.get('set-cookie').split(';')[0];
  await manage('POST', admin, { email: 'invitada@ejemplo.com', rol: 'integrante', nombre: 'Invitada' });
  const token = tokenFromCall(mail.calls.at(-1));
  const path = `/api/equipos/${equipo}/tareas`;
  const create = async titulo => {
    const response = await call(crearTarea, postRequest(path, { titulo, responsable: 'invitada@ejemplo.com' }, { cookie: admin }), env, { equipo });
    assert.equal(response.status, 201);
    return (await response.json()).tarea;
  };
  const kept = await create('Reservada');
  const changed = await create('Reasignada');
  assert.deepEqual(kept.responsablePendiente, { email: 'invitada@ejemplo.com', nombre: 'Invitada' });
  const list = async cookie => (await (await call(listarTareas, getRequest(path, { cookie }), env, { equipo })).json()).tareas;
  assert.equal((await list(admin)).find(row => row.id === kept.id).responsablePendiente.email, 'invitada@ejemplo.com');
  assert.ok(!JSON.stringify(await list(member)).includes('invitada@ejemplo.com'));
  const patch = (cookie, id, body) => call(actualizarTarea, new Request(`${ORIGIN}${path}/${id}`, { method: 'PATCH', headers: { origin: ORIGIN, cookie, 'content-type': 'application/json' }, body: JSON.stringify(body) }), env, { equipo, tarea: id });
  assert.equal((await patch(member, kept.id, { responsable: 'usr-valentina' })).status, 403);
  assert.equal((await patch(admin, changed.id, { responsable: 'usr-valentina' })).status, 200);
  const login = await call(confirmar, postRequest('/api/acceso/confirmar', { token }), env);
  assert.equal(login.status, 200);
  const invitedCookie = login.headers.get('set-cookie').split(';')[0];
  const invited = await readTeams(env, invitedCookie);
  const after = await list(invitedCookie);
  assert.equal(after.find(row => row.id === kept.id).responsable.id, invited.id);
  assert.equal(after.find(row => row.id === changed.id).responsable.id, 'usr-valentina');
  const notices = await (await call(listarAvisos, getRequest('/api/avisos', { cookie: invitedCookie }), env)).json();
  assert.deepEqual(notices.avisos.map(row => row.taskId), [kept.id]);
  assert.equal((await call(confirmar, postRequest('/api/acceso/confirmar', { token }), env)).status, 401);
});

test('reasignar la única tarea reservada no cancela la invitación al equipo', async (t) => {
  const db = seed();
  const mail = captureMail();
  t.after(() => { mail.restore(); db.close(); });
  const env = makeEnv(db);
  const admin = await signIn(env, mail, 'valentina.ruiz@ejemplo.com');
  const equipo = 'eq-operaciones';
  const email = 'sin-reserva@ejemplo.com';
  const path = `/api/equipos/${equipo}/tareas`;
  assert.equal((await roster(env, equipo)('POST', admin, { email, rol: 'integrante' })).status, 202);
  const token = tokenFromCall(mail.calls.at(-1));
  const created = await call(crearTarea, postRequest(path, { titulo: 'Única reserva', responsable: email }, { cookie: admin }), env, { equipo });
  assert.equal(created.status, 201);
  const { tarea } = await created.json();
  assert.equal(tarea.responsablePendiente.email, email);
  const reassigned = await call(actualizarTarea, new Request(`${ORIGIN}${path}/${tarea.id}`, {
    method: 'PATCH', headers: { origin: ORIGIN, cookie: admin, 'content-type': 'application/json' },
    body: JSON.stringify({ responsable: 'usr-valentina' })
  }), env, { equipo, tarea: tarea.id });
  assert.equal(reassigned.status, 200);
  const login = await call(confirmar, postRequest('/api/acceso/confirmar', { token }), env);
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const session = await readTeams(env, cookie);
  assert.deepEqual(session.equipos, [{ id: equipo, nombre: 'Operaciones de clientes', rol: 'integrante' }]);
  const board = await call(listarTareas, getRequest(path, { cookie }), env, { equipo });
  assert.equal(board.status, 200);
  const row = (await board.json()).tareas.find(({ id }) => id === tarea.id);
  assert.equal(row.responsable.id, 'usr-valentina');
  assert.ok(!row.responsablePendiente);
  const notices = await call(listarAvisos, getRequest('/api/avisos', { cookie }), env);
  assert.equal(notices.status, 200);
  assert.deepEqual((await notices.json()).avisos, []);
});

test('una reserva concurrente con el canje no queda huérfana', async (t) => {
  const db = seed();
  const mail = captureMail();
  t.after(() => { mail.restore(); db.close(); });
  const env = makeEnv(db);
  const admin = await signIn(env, mail, 'valentina.ruiz@ejemplo.com');
  const equipo = 'eq-operaciones';
  await roster(env, equipo)('POST', admin, { email: 'carrera@ejemplo.com', rol: 'integrante' });
  const token = tokenFromCall(mail.calls.at(-1));
  const prepare = db.prepare;
  let invitedCookie;
  db.prepare = sql => {
    const statement = prepare(sql);
    if (sql.startsWith('SELECT 1 AS present FROM pending_team_invites')) {
      const first = statement.first;
      statement.first = async () => {
        const invite = await first();
        const login = await call(confirmar, postRequest('/api/acceso/confirmar', { token }), env);
        assert.equal(login.status, 200);
        invitedCookie = login.headers.get('set-cookie').split(';')[0];
        return invite;
      };
    }
    return statement;
  };
  const path = `/api/equipos/${equipo}/tareas`;
  const created = await call(crearTarea, postRequest(path, { titulo: 'Carrera', responsable: 'carrera@ejemplo.com' }, { cookie: admin }), env, { equipo });
  assert.equal(created.status, 201);
  const task = (await created.json()).tarea;
  const invited = await readTeams(env, invitedCookie);
  assert.equal(task.responsable.id, invited.id);
  assert.ok(!task.responsablePendiente);
});

test('invitar desde el diálogo de nueva tarea deja ver el tablero tras canjear, sin auto-login', async (t) => {
  const db = seed();
  const mail = captureMail();
  t.after(() => { mail.restore(); db.close(); });
  const env = makeEnv(db);
  const admin = await signIn(env, mail, 'valentina.ruiz@ejemplo.com');
  const sessionsBefore = db.query('SELECT COUNT(*) AS total FROM sessions')[0].total;
  // El diálogo de nueva tarea invita con el mismo endpoint y modelo de la nómina.
  const invited = await roster(env, 'eq-operaciones')('POST', admin, { email: 'desde-dialogo@ejemplo.com', rol: 'integrante' });
  await expectResponse(invited, 202, { ok: true, mensaje: 'Invitación registrada. La persona tendrá acceso cuando confirme su enlace.' });
  assert.equal(db.query('SELECT COUNT(*) AS total FROM sessions')[0].total, sessionsBefore, 'la invitación por sí sola no abre sesión');
  const token = tokenFromCall(mail.calls.at(-1));
  const login = await call(confirmar, postRequest('/api/acceso/confirmar', { token }), env);
  assert.equal(login.status, 200);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const session = await readTeams(env, cookie);
  assert.deepEqual(session.equipos, [{ id: 'eq-operaciones', nombre: 'Operaciones de clientes', rol: 'integrante' }]);
  const tasks = await call(listarTareas, getRequest('/api/equipos/eq-operaciones/tareas', { cookie }), env, { equipo: 'eq-operaciones' });
  assert.equal(tasks.status, 200, 'tras canjear, la persona ve el tablero del equipo');
  assert.equal((await tasks.json()).ok, true);
});

test('responde igual a direcciones conocidas y desconocidas', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const env = makeEnv(db);
    const conocida = await call(solicitar, postRequest('/api/acceso/solicitar', { email: 'valentina.ruiz@ejemplo.com' }), env);
    const desconocida = await call(solicitar, postRequest('/api/acceso/solicitar', { email: 'nadie@ejemplo.com' }), env);
    assert.equal(conocida.status, 202);
    assert.equal(desconocida.status, 202);
    assert.deepEqual(await conocida.json(), await desconocida.json());
    assert.equal(mail.calls.length, 1, 'solo se avisa a la dirección invitada');
    assert.equal(db.query('SELECT COUNT(*) AS total FROM login_challenges')[0].total, 1);
  } finally {
    mail.restore();
    db.close();
  }
});

test('rechaza un origen distinto sin crear el desafío', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const env = makeEnv(db);
    const response = await call(solicitar, postRequest('/api/acceso/solicitar', { email: 'valentina.ruiz@ejemplo.com' }, { origin: 'https://otro.example' }), env);
    assert.equal(response.status, 403);
    assert.equal(mail.calls.length, 0);
    assert.equal(db.query('SELECT COUNT(*) AS total FROM login_challenges')[0].total, 0);
  } finally {
    mail.restore();
    db.close();
  }
});

test('envía el enlace por email sin exponer el token en la respuesta', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const env = makeEnv(db);
    const response = await call(solicitar, postRequest('/api/acceso/solicitar', { email: 'valentina.ruiz@ejemplo.com' }), env);
    const body = await response.text();
    const emailCall = mail.calls[0];
    assert.equal(emailCall.url, 'https://api.resend.com/emails');
    assert.equal(emailCall.init.headers.Authorization, 'Bearer clave-de-prueba');
    const payload = JSON.parse(emailCall.init.body);
    assert.deepEqual(payload.to, ['valentina.ruiz@ejemplo.com']);
    assert.equal(payload.from, 'Tablero <no-reply@ejemplo.com>');
    const token = tokenFromCall(emailCall);
    assert.ok(token, 'el email incluye un enlace con token');
    assert.ok(!body.includes(token), 'la respuesta de la API no incluye el token');
    assert.equal(response.headers.get('set-cookie'), null);
  } finally {
    mail.restore();
    db.close();
  }
});

test('no reenvía el enlace dentro del minuto', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const env = makeEnv(db);
    await call(solicitar, postRequest('/api/acceso/solicitar', { email: 'valentina.ruiz@ejemplo.com' }), env);
    const emitted = db.query('SELECT issued_at FROM login_challenges')[0].issued_at;
    const second = await call(solicitar, postRequest('/api/acceso/solicitar', { email: 'valentina.ruiz@ejemplo.com' }), env);
    assert.equal(second.status, 202);
    assert.equal(mail.calls.length, 1, 'no se envía un segundo email dentro del minuto');
    assert.equal(db.query('SELECT issued_at FROM login_challenges')[0].issued_at, emitted);
  } finally {
    mail.restore();
    db.close();
  }
});

test('canjea el enlace una sola vez y deja una cookie segura', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const env = makeEnv(db);
    await call(solicitar, postRequest('/api/acceso/solicitar', { email: 'valentina.ruiz@ejemplo.com' }), env);
    const token = tokenFromCall(mail.calls[0]);
    const response = await call(confirmar, postRequest('/api/acceso/confirmar', { token }), env);
    assert.equal(response.status, 200);
    const cookie = response.headers.get('set-cookie');
    assert.ok(cookie.startsWith('__Host-board_session='), 'cookie con prefijo __Host-');
    assert.match(cookie, /Path=\//);
    assert.match(cookie, /Secure/);
    assert.match(cookie, /HttpOnly/);
    assert.match(cookie, /SameSite=Strict/);
    const repeat = await call(confirmar, postRequest('/api/acceso/confirmar', { token }), env);
    assert.equal(repeat.status, 401);
    assert.equal(db.query('SELECT COUNT(*) AS total FROM sessions')[0].total, 1);
  } finally {
    mail.restore();
    db.close();
  }
});

test('el enfriamiento sigue vigente después de canjear el enlace', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const env = makeEnv(db);
    await call(solicitar, postRequest('/api/acceso/solicitar', { email: 'valentina.ruiz@ejemplo.com' }), env);
    const token = tokenFromCall(mail.calls[0]);
    const issued = db.query('SELECT issued_at FROM login_challenges')[0].issued_at;
    const login = await call(confirmar, postRequest('/api/acceso/confirmar', { token }), env);
    assert.equal(login.status, 200);
    const again = await call(solicitar, postRequest('/api/acceso/solicitar', { email: 'valentina.ruiz@ejemplo.com' }), env);
    assert.equal(again.status, 202);
    assert.equal(mail.calls.length, 1, 'no se reenvía el enlace después de canjearlo');
    assert.equal(db.query('SELECT issued_at FROM login_challenges')[0].issued_at, issued);
  } finally {
    mail.restore();
    db.close();
  }
});

test('un enlace usado en paralelo sólo genera una sesión', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const env = makeEnv(db);
    await call(solicitar, postRequest('/api/acceso/solicitar', { email: 'valentina.ruiz@ejemplo.com' }), env);
    const token = tokenFromCall(mail.calls[0]);
    const [one, two] = await Promise.all([
      call(confirmar, postRequest('/api/acceso/confirmar', { token }), env),
      call(confirmar, postRequest('/api/acceso/confirmar', { token }), env)
    ]);
    const winners = [one, two].filter((response) => response.status === 200).length;
    assert.equal(winners, 1);
    assert.equal(db.query('SELECT COUNT(*) AS total FROM sessions')[0].total, 1);
  } finally {
    mail.restore();
    db.close();
  }
});

test('no acepta un enlace vencido', async () => {
  const db = seed();
  try {
    const env = makeEnv(db);
    const token = 'token_vencido_de_prueba_0123456789abcdef';
    const past = new Date(Date.now() - 3600_000).toISOString();
    db.exec(`INSERT INTO login_challenges (id,user_id,token_hash,issued_at,expires_at,consumed_at,last_issued_at) VALUES ('ch-vencido','usr-valentina','${sha256(token)}','${past}','${past}',NULL,'${past}')`);
    const response = await call(confirmar, postRequest('/api/acceso/confirmar', { token }), env);
    assert.equal(response.status, 401);
    assert.equal(db.query('SELECT COUNT(*) AS total FROM sessions')[0].total, 0);
  } finally {
    db.close();
  }
});

test('lista sólo los equipos propios y no expone los ajenos', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const env = makeEnv(db);
    await call(solicitar, postRequest('/api/acceso/solicitar', { email: 'valentina.ruiz@ejemplo.com' }), env);
    const token = tokenFromCall(mail.calls[0]);
    const login = await call(confirmar, postRequest('/api/acceso/confirmar', { token }), env);
    const cookie = login.headers.get('set-cookie').split(';')[0];

    const anonymous = await call(listarEquipos, getRequest('/api/equipos'), env);
    assert.equal(anonymous.status, 401);

    const list = await call(listarEquipos, getRequest('/api/equipos', { cookie }), env);
    assert.equal(list.status, 200);
    const payload = await list.json();
    assert.deepEqual(payload.equipos.map((team) => team.id).sort(), ['eq-operaciones', 'eq-rrhh']);

    const ajeno = await call(verEquipo, getRequest('/api/equipos/eq-privado', { cookie }), env, { equipo: 'eq-privado' });
    assert.equal(ajeno.status, 404);

    for (const teamId of ["' OR '1'='1", '%', '../eq-operaciones', 'eq-operaciones; DROP TABLE teams', 'EQ-PRIVADO']) {
      const hostile = await call(verEquipo, getRequest(`/api/equipos/${encodeURIComponent(teamId)}`, { cookie }), env, { equipo: teamId });
      assert.equal(hostile.status, 404, `El equipo hostil respondió ${hostile.status}: ${teamId}`);
    }

    db.exec("DELETE FROM memberships WHERE user_id = 'usr-valentina' AND team_id = 'eq-rrhh'");
    const revocado = await call(verEquipo, getRequest('/api/equipos/eq-rrhh', { cookie }), env, { equipo: 'eq-rrhh' });
    assert.equal(revocado.status, 404);
  } finally {
    mail.restore();
    db.close();
  }
});

test('cerrar sesión invalida la sesión', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const env = makeEnv(db);
    await call(solicitar, postRequest('/api/acceso/solicitar', { email: 'valentina.ruiz@ejemplo.com' }), env);
    const token = tokenFromCall(mail.calls[0]);
    const login = await call(confirmar, postRequest('/api/acceso/confirmar', { token }), env);
    const cookie = login.headers.get('set-cookie').split(';')[0];

    const logout = await call(salir, postRequest('/api/acceso/salir', {}, { cookie }), env);
    assert.equal(logout.status, 200);
    assert.match(logout.headers.get('set-cookie'), /Max-Age=0/);

    const after = await call(listarEquipos, getRequest('/api/equipos', { cookie }), env);
    assert.equal(after.status, 401);
  } finally {
    mail.restore();
    db.close();
  }
});

test('sin configuración de correo no crea desafíos ni envía', async () => {
  const db = seed();
  const mail = captureMail();
  try {
    const env = makeEnv(db, { RESEND_API_KEY: '', MAIL_FROM: '' });
    const response = await call(solicitar, postRequest('/api/acceso/solicitar', { email: 'valentina.ruiz@ejemplo.com' }), env);
    assert.equal(response.status, 202);
    assert.equal(mail.calls.length, 0);
    assert.equal(db.query('SELECT COUNT(*) AS total FROM login_challenges')[0].total, 0);
  } finally {
    mail.restore();
    db.close();
  }
});
