import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createTestD1 } from '../tools/sqlite-d1.mjs';
import { onRequestPost as solicitar } from '../functions/api/acceso/solicitar.js';
import { onRequestPost as confirmar } from '../functions/api/acceso/confirmar.js';
import { listarEquipos } from '../functions/_shared/equipos.mjs';
import { actualizarPerfil } from '../functions/_shared/equipos.mjs';
import { listarTareas } from '../functions/_shared/tareas.mjs';

const SCHEMA = ['0001_access.sql', '0002_tareas.sql', '0003_avisos.sql', '0004_equipos-bootstrap.sql', '0005_pending-task-assign.sql']
  .map(name => readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8')).join('\n');
const ORIGIN = 'https://tablero.example';

function seed() {
  const db = createTestD1(SCHEMA);
  const now = new Date().toISOString();
  db.exec(`INSERT INTO teams (id,name,created_at) VALUES ('eq-operaciones','Operaciones de clientes','${now}')`);
  db.exec(`INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-valentina','valentina.ruiz@ejemplo.com','Valentina Ruiz',1,'${now}')`);
  db.exec(`INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-valentina','eq-operaciones','coordinador','${now}')`);
  return db;
}

const makeEnv = (db) => ({ DB: db, APP_ORIGIN: ORIGIN, RESEND_API_KEY: 'clave-de-prueba', MAIL_FROM: 'Tablero <no-reply@ejemplo.com>' });

async function call(handler, request, env, params = {}) {
  const pending = [];
  const response = await handler({ request, env, waitUntil: (p) => pending.push(p), params });
  await Promise.allSettled(pending);
  return response;
}

function patchRequest(body, cookie, origin = ORIGIN) {
  return new Request(`${ORIGIN}/api/perfil`, {
    method: 'PATCH',
    headers: { cookie, origin, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

async function signIn(env) {
  const sent = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    sent.push({ init });
    return new Response(JSON.stringify({ id: 'email_1' }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  try {
    await call(solicitar, new Request(`${ORIGIN}/api/acceso/solicitar`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ email: 'valentina.ruiz@ejemplo.com' })
    }), env);
    const payload = JSON.parse(sent[0].init.body);
    const token = payload.text.match(/#token=([A-Za-z0-9_-]+)/)[1];
    const login = await call(confirmar, new Request(`${ORIGIN}/api/acceso/confirmar`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: ORIGIN },
      body: JSON.stringify({ token })
    }), env);
    return login.headers.get('set-cookie').split(';')[0];
  } finally {
    globalThis.fetch = original;
  }
}

test('PATCH /api/perfil actualiza el nombre visible y se refleja en equipos', async () => {
  const db = seed();
  try {
    const env = makeEnv(db);
    const cookie = await signIn(env);
    const response = await call(actualizarPerfil, patchRequest({ nombreVisible: '  Valen Nueva  ' }, cookie), env);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), { ok: true, nombre: 'Valen Nueva' });
    const session = await (await call(listarEquipos, new Request(`${ORIGIN}/api/equipos`, { headers: { cookie } }), env)).json();
    assert.equal(session.nombre, 'Valen Nueva');
  } finally {
    db.close();
  }
});

test('PATCH /api/perfil rechaza datos inválidos sin modificar el perfil', async () => {
  const db = seed();
  try {
    const env = makeEnv(db);
    const cookie = await signIn(env);
    const before = await (await call(listarEquipos, new Request(`${ORIGIN}/api/equipos`, { headers: { cookie } }), env)).json();
    for (const [body, status, error] of [
      [{ nombreVisible: '' }, 400, 'Escribí un nombre visible de hasta 100 caracteres.'],
      [{ nombreVisible: 'x'.repeat(101) }, 400, 'Escribí un nombre visible de hasta 100 caracteres.'],
      [{ nombreVisible: '  ' }, 400, 'Escribí un nombre visible de hasta 100 caracteres.'],
      [{ otro: 'x' }, 400, 'Datos inválidos.']
    ]) {
      const response = await call(actualizarPerfil, patchRequest(body, cookie), env);
      assert.equal(response.status, status);
      assert.deepEqual(await response.json(), { ok: false, error });
      const after = await (await call(listarEquipos, new Request(`${ORIGIN}/api/equipos`, { headers: { cookie } }), env)).json();
      assert.deepEqual(after, before);
    }
  } finally {
    db.close();
  }
});

test('PATCH /api/perfil exige sesión y mismo origen', async () => {
  const db = seed();
  try {
    const env = makeEnv(db);
    const anon = await call(actualizarPerfil, patchRequest({ nombreVisible: 'Alguien' }, ''), env);
    assert.equal(anon.status, 401);
    const cookie = await signIn(env);
    const wrongOrigin = await call(actualizarPerfil, patchRequest({ nombreVisible: 'Alguien' }, cookie, 'https://otro.example'), env);
    assert.equal(wrongOrigin.status, 403);
    assert.deepEqual(await wrongOrigin.json(), { ok: false, error: 'Origen no permitido.' });
  } finally {
    db.close();
  }
});

test('el cambio de nombre visible se refleja en las tareas que el tablero recarga', async () => {
  const db = seed();
  try {
    const now = new Date().toISOString();
    db.exec(`INSERT INTO tasks (id,team_id,title,description,status,priority,assignee_id,created_by,due_date,created_at,updated_at) VALUES ('TSK-0001','eq-operaciones','Revisar el presupuesto','Comparar la versión revisada.','en curso','alta','usr-valentina','usr-valentina','2026-10-15','${now}','${now}')`);
    const env = makeEnv(db);
    const cookie = await signIn(env);
    const tareasRequest = () => call(listarTareas, new Request(`${ORIGIN}/api/equipos/eq-operaciones/tareas`, { headers: { cookie } }), env, { equipo: 'eq-operaciones' });
    const before = await (await tareasRequest()).json();
    assert.deepEqual(before.tareas[0].responsable, { id: 'usr-valentina', nombre: 'Valentina Ruiz' });
    const response = await call(actualizarPerfil, patchRequest({ nombreVisible: 'Valen Nueva' }, cookie), env);
    assert.equal(response.status, 200);
    // S1: this is the data the board refresh consumes after a name change,
    // so the reloaded grid shows the new name without a page reload.
    const after = await (await tareasRequest()).json();
    assert.deepEqual(after.tareas[0].responsable, { id: 'usr-valentina', nombre: 'Valen Nueva' });
  } finally {
    db.close();
  }
});
