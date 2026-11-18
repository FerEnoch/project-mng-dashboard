import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createTestD1 } from '../tools/sqlite-d1.mjs';
import { onRequestPost as solicitar } from '../functions/api/acceso/solicitar.js';
import { onRequestPost as confirmar } from '../functions/api/acceso/confirmar.js';
import { onRequestPost as salir } from '../functions/api/acceso/salir.js';
import { listarEquipos, verEquipo } from '../functions/_shared/equipos.mjs';

const SCHEMA = readFileSync(new URL('../migrations/0001_access.sql', import.meta.url), 'utf8');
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
