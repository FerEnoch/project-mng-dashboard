// Local development harness: serves the static app and the real Pages
// Functions on one origin, backed by Node's built-in SQLite instead of D1.
//
//   node tools/dev-server.mjs
//   http://127.0.0.1:8788/          portada
//   http://127.0.0.1:8788/tablero  tablero de tareas
//   http://127.0.0.1:8788/acceso
//
// Emails are not sent: the link that would have been emailed is printed in
// this terminal. This harness is for local development only.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTestD1 } from './sqlite-d1.mjs';
import { onRequestPost as solicitar } from '../functions/api/acceso/solicitar.js';
import { onRequestPost as confirmar } from '../functions/api/acceso/confirmar.js';
import { onRequestPost as salir } from '../functions/api/acceso/salir.js';
import { listarEquipos, crearEquipo, verEquipo, actualizarPerfil, listarIntegrantes, invitarIntegrante, cambiarRolIntegrante, quitarIntegrante } from '../functions/_shared/equipos.mjs';
import { listarTareas, crearTarea, actualizarTarea, eliminarTarea } from '../functions/_shared/tareas.mjs';
import { listarAvisos, marcarAvisoLeido, eliminarAviso } from '../functions/_shared/avisos.mjs';

const PUBLIC_DIR = fileURLToPath(new URL('../public/', import.meta.url));
const SCHEMA = ['0001_access.sql', '0002_tareas.sql', '0003_avisos.sql', '0004_equipos-bootstrap.sql']
  .map((name) => readFileSync(new URL(`../migrations/${name}`, import.meta.url), 'utf8'))
  .join('\n');
const PORT = Number(process.env.PORT || 8788);
const ORIGIN = `http://127.0.0.1:${PORT}`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webm': 'video/webm'
};

const db = createTestD1(SCHEMA);
const now = new Date().toISOString();
db.exec(`INSERT INTO teams (id,name,created_at) VALUES ('eq-operaciones','Operaciones de clientes','${now}')`);
db.exec(`INSERT INTO teams (id,name,created_at) VALUES ('eq-rrhh','Recursos humanos','${now}')`);
db.exec(`INSERT INTO teams (id,name,created_at) VALUES ('eq-privado','Equipo de otra organización','${now}')`);
db.exec(`INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-valentina','valentina.ruiz@ejemplo.com','Valentina Ruiz',1,'${now}')`);
db.exec(`INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-integrante','integrante@ejemplo.com','Integrante Norte',1,'${now}')`);
db.exec(`INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-paula','paula.suarez@ejemplo.com','Paula Suárez',1,'${now}')`);
db.exec(`INSERT INTO users (id,email_normalized,display_name,active,created_at) VALUES ('usr-otro','otro@ejemplo.com','Otro Integrante',1,'${now}')`);
db.exec(`INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-valentina','eq-operaciones','coordinador','${now}')`);
db.exec(`INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-integrante','eq-operaciones','integrante','${now}')`);
db.exec(`INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-paula','eq-operaciones','integrante','${now}')`);
db.exec(`INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-valentina','eq-rrhh','integrante','${now}')`);
db.exec(`INSERT INTO memberships (user_id,team_id,role,created_at) VALUES ('usr-otro','eq-privado','coordinador','${now}')`);
db.exec(`INSERT INTO tasks (id,team_id,title,description,status,priority,assignee_id,created_by,due_date,created_at,updated_at) VALUES ('TSK-001','eq-operaciones','Revisar el presupuesto de imprenta','Comparar la versión revisada con las 250 unidades acordadas.','en curso','alta','usr-valentina','usr-valentina','2026-10-15','${now}','${now}')`);
db.exec(`INSERT INTO tasks (id,team_id,title,description,status,priority,assignee_id,created_by,due_date,created_at,updated_at) VALUES ('TSK-002','eq-operaciones','Revisar los textos del kit de bienvenida','Revisar el tono y los datos de contacto antes de imprimir.','pendiente','media','usr-valentina','usr-valentina','2026-10-20','${now}','${now}')`);
db.exec(`INSERT INTO tasks (id,team_id,title,description,status,priority,assignee_id,created_by,due_date,created_at,updated_at) VALUES ('TSK-003','eq-operaciones','Confirmar la sala de reuniones','Llamar al local y confirmar la reserva.','pendiente','baja','usr-valentina','usr-valentina',NULL,'${now}','${now}')`);
db.exec(`INSERT INTO tasks (id,team_id,title,description,status,priority,assignee_id,created_by,due_date,created_at,updated_at) VALUES
  ('TSK-004','eq-operaciones','Confirmar el horario de las entregas','Coordinar la recepción con el equipo que abre el local.','en revision','alta','usr-integrante','usr-valentina','2026-10-14','${now}','${now}'),
  ('TSK-005','eq-operaciones','Actualizar los contactos de soporte','Verificar los canales de atención que figuran en el kit.','pendiente','media','usr-integrante','usr-valentina','2026-10-21','${now}','${now}'),
  ('TSK-006','eq-operaciones','Preparar la encuesta de seguimiento','Redactar preguntas sobre la primera semana de incorporación.','en curso','media','usr-paula','usr-valentina','2026-10-22','${now}','${now}'),
  ('TSK-007','eq-operaciones','Revisar el inventario de kits','Anotar los materiales que hay que reponer antes de la próxima entrega.','pendiente','alta','usr-paula','usr-valentina','2026-10-23','${now}','${now}'),
  ('TSK-008','eq-operaciones','Publicar las notas de traspaso','Dejar por escrito quién responde cada consulta.','completada','baja','usr-paula','usr-valentina',NULL,'${now}','${now}')`);
db.exec(`INSERT INTO tasks (id,team_id,title,description,status,priority,assignee_id,created_by,due_date,created_at,updated_at) VALUES ('TSK-101','eq-rrhh','Actualizar el registro de Novelas y contrataciones','','pendiente','media','usr-valentina','usr-valentina',NULL,'${now}','${now}')`);

const env = {
  DB: db,
  APP_ORIGIN: process.env.APP_ORIGIN || ORIGIN,
  RESEND_API_KEY: 'clave-de-desarrollo',
  MAIL_FROM: 'Tablero <no-reply@localhost>'
};

const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  if (String(input).startsWith('https://api.resend.com/emails')) {
    const payload = JSON.parse(init.body);
    const accessLink = payload.text.match(/https?:\/\/\S+#token=[A-Za-z0-9_-]+/)?.[0];
    const anyLink = payload.text.match(/https?:\/\/[^\s]+/)?.[0];
    if (accessLink) {
      console.log(`\n[dev] Email simulado para ${payload.to[0]}:\n${accessLink}\n`);
    } else {
      console.log(`\n[dev] Email simulado para ${payload.to[0]} | asunto: ${payload.subject}\n${anyLink ?? '(sin enlace)'}\n${payload.text.slice(0, 200)}\n`);
    }
    return new Response(JSON.stringify({ id: 'dev_email' }), {
      status: 200,
      headers: { 'content-type': 'application/json' }
    });
  }
  return realFetch(input, init);
};

function matchRoute(method, pathname) {
  if (method === 'POST' && pathname === '/api/acceso/solicitar') return { handler: solicitar, params: {} };
  if (method === 'POST' && pathname === '/api/acceso/confirmar') return { handler: confirmar, params: {} };
  if (method === 'POST' && pathname === '/api/acceso/salir') return { handler: salir, params: {} };
  if (method === 'GET' && pathname === '/api/equipos') return { handler: listarEquipos, params: {} };
  if (method === 'POST' && pathname === '/api/equipos') return { handler: crearEquipo, params: {} };
  if (method === 'PATCH' && pathname === '/api/perfil') return { handler: actualizarPerfil, params: {} };
  if (method === 'GET' && pathname === '/api/avisos') return { handler: listarAvisos, params: {} };
  const leido = pathname.match(/^\/api\/avisos\/([^/]+)\/leido$/);
  if (method === 'POST' && leido) return { handler: marcarAvisoLeido, params: { aviso: decodeURIComponent(leido[1]) } };
  const aviso = pathname.match(/^\/api\/avisos\/([^/]+)$/);
  if (method === 'DELETE' && aviso) return { handler: eliminarAviso, params: { aviso: decodeURIComponent(aviso[1]) } };
  const tasks = pathname.match(/^\/api\/equipos\/([^/]+)\/tareas(?:\/([^/]+))?$/);
  if (tasks) {
    const params = { equipo: decodeURIComponent(tasks[1]), tarea: tasks[2] ? decodeURIComponent(tasks[2]) : undefined };
    if (method === 'GET' && !params.tarea) return { handler: listarTareas, params };
    if (method === 'POST' && !params.tarea) return { handler: crearTarea, params };
    if (method === 'PATCH' && params.tarea) return { handler: actualizarTarea, params };
    if (method === 'DELETE' && params.tarea) return { handler: eliminarTarea, params };
  }
  const members = pathname.match(/^\/api\/equipos\/([^/]+)\/integrantes$/);
  if (members) {
    const handlers = { GET: listarIntegrantes, POST: invitarIntegrante, PATCH: cambiarRolIntegrante, DELETE: quitarIntegrante };
    return Object.hasOwn(handlers, method) ? { handler: handlers[method], params: { equipo: decodeURIComponent(members[1]) } } : null;
  }
  if (method === 'GET' && pathname.startsWith('/api/equipos/')) {
    return { handler: verEquipo, params: { equipo: decodeURIComponent(pathname.slice('/api/equipos/'.length)) } };
  }
  return null;
}

// Dev-only: reconstruct the public-facing URL so origin checks behave like
// production. tailscale serve terminates TLS; anything that is not loopback
// arrives over https.
function publicUrl(req) {
  const rawHost = req.headers.host;
  const host = Array.isArray(rawHost) ? rawHost[0] : rawHost;
  const rawProto = req.headers['x-forwarded-proto'];
  const forwarded = Array.isArray(rawProto) ? rawProto[0] : rawProto;
  const loopback = !host || host.startsWith('127.') || host === 'localhost' || host.startsWith('localhost:');
  const scheme = forwarded || (loopback ? 'http' : 'https');
  return new URL(req.url, `${scheme}://${host || `127.0.0.1:${PORT}`}`);
}

async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return chunks.length ? Buffer.concat(chunks) : undefined;
}

async function serveStatic(pathname, res) {
  const cleanPaths = { '/': '/index.html', '/tablero': '/tablero.html', '/acceso': '/acceso.html' };
  const relative = cleanPaths[pathname] ?? pathname;
  const target = join(PUBLIC_DIR, normalize(relative).replace(/^(\.\.[/\\])+/, ''));
  if (!target.startsWith(PUBLIC_DIR) || !existsSync(target)) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('No encontrado');
    return;
  }
  const body = await readFile(target);
  res.writeHead(200, { 'content-type': MIME[extname(target)] || 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(body);
}

const server = createServer(async (req, res) => {
  const url = publicUrl(req);
  const route = matchRoute(req.method, url.pathname);
  if (!route) {
    await serveStatic(url.pathname, res);
    return;
  }
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined || name === 'host' || name === 'connection') continue;
    headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  const body = await readBody(req);
  const request = new Request(url.toString(), { method: req.method, headers, body });
  try {
    const response = await route.handler({ request, env, params: route.params, waitUntil: (promise) => promise.catch(() => undefined) });
    const payload = Buffer.from(await response.arrayBuffer());
    const outgoing = {};
    for (const [name, value] of response.headers.entries()) outgoing[name] = value;
    res.writeHead(response.status, outgoing);
    res.end(payload);
  } catch (error) {
    console.error('[dev] Error en la función:', error);
    res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ ok: false, error: 'Error interno.' }));
  }
});

server.listen(PORT, '127.0.0.1', () => {
  const origin = `http://127.0.0.1:${server.address().port}`;
  if (!process.env.APP_ORIGIN) env.APP_ORIGIN = origin;
  console.log(`[dev] Portada en        ${origin}/`);
  console.log(`[dev] Tablero en        ${origin}/tablero`);
  console.log(`[dev] Acceso en         ${origin}/acceso`);
  console.log('[dev] Integrante de prueba: valentina.ruiz@ejemplo.com');
});
