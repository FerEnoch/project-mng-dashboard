// Team endpoints. Every read is scoped to the signed-in member's membership
// rows, so another team's roster is indistinguishable from a missing team.

import { json, readSession, listTeams, findTeam, isSameOrigin, readJson, randomToken, normalizeEmail, issueLoginLink } from './access.mjs';
import { mailConfigured } from './mail.mjs';

const error = (message, status) => json({ ok: false, error: message }, status);
const noSession = () => error('Sesión inválida o vencida.', 401);
const notFound = () => error('Equipo no encontrado.', 404);
const notCoordinator = () => error('Sólo la coordinación puede gestionar integrantes.', 403);
const view = (team) => ({ id: team.id, nombre: team.name, rol: team.role });
const validRole = (role) => role === 'coordinador' || role === 'integrante';
const cleanName = (name) => typeof name === 'string' ? name.trim().normalize('NFC') : '';
const validName = (name) => name.length > 0 && name.length <= 100 && !/[\u0000-\u001f\u007f]/u.test(name);

async function requireTeam(request, env, params, write = false) {
  if (write && !isSameOrigin(request, env)) return { failure: error('Origen no permitido.', 403) };
  const session = await readSession(request, env);
  if (!session) return { failure: noSession() };
  const team = await findTeam(env, session, params.equipo);
  if (!team) return { failure: notFound() };
  if (write && team.role !== 'coordinador') return { failure: notCoordinator() };
  return { session, team };
}

async function readFields(request, allowed) {
  const parsed = await readJson(request);
  if (parsed.reason === 'too-large') return { failure: error('Solicitud demasiado grande.', 413) };
  if (!parsed.ok || Object.keys(parsed.body).some((key) => !allowed.includes(key))) {
    return { failure: error('Datos inválidos.', 400) };
  }
  return { body: parsed.body };
}

export async function listarEquipos({ request, env }) {
  const session = await readSession(request, env);
  if (!session) return noSession();
  const teams = await listTeams(env, session);
  return json({ ok: true, id: session.user_id, nombre: session.display_name, equipos: teams.map(view) });
}

export async function crearEquipo({ request, env }) {
  if (!isSameOrigin(request, env)) return error('Origen no permitido.', 403);
  const session = await readSession(request, env);
  if (!session) return noSession();
  const { body, failure } = await readFields(request, ['nombre', 'nombreVisible']);
  if (failure) return failure;
  const name = cleanName(body.nombre);
  const displayName = cleanName(body.nombreVisible);
  if (!validName(name)) return error('Escribí un nombre de equipo de hasta 100 caracteres.', 400);
  if (!validName(displayName)) return error('Escribí un nombre visible de hasta 100 caracteres.', 400);

  const id = `eq-${randomToken(16)}`;
  const now = new Date().toISOString();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO teams (id, name, created_at) VALUES (?, ?, ?)').bind(id, name, now),
    env.DB.prepare('UPDATE users SET display_name = ? WHERE id = ?').bind(displayName, session.user_id),
    env.DB.prepare("INSERT INTO memberships (user_id, team_id, role, created_at) VALUES (?, ?, 'coordinador', ?)")
      .bind(session.user_id, id, now)
  ]);
  return json({ ok: true, equipo: view({ id, name, role: 'coordinador' }) }, 201);
}

export async function verEquipo({ request, env, params }) {
  const { team, failure } = await requireTeam(request, env, params);
  if (failure) return failure;
  return json({ ok: true, equipo: view(team) });
}

export async function actualizarPerfil({ request, env }) {
  if (!isSameOrigin(request, env)) return error('Origen no permitido.', 403);
  const session = await readSession(request, env);
  if (!session) return noSession();
  const { body, failure } = await readFields(request, ['nombreVisible']);
  if (failure) return failure;
  const displayName = cleanName(body.nombreVisible);
  if (!validName(displayName)) return error('Escribí un nombre visible de hasta 100 caracteres.', 400);
  await env.DB.prepare('UPDATE users SET display_name = ? WHERE id = ?').bind(displayName, session.user_id).run();
  return json({ ok: true, nombre: displayName });
}

export async function listarIntegrantes({ request, env, params }) {
  const { session, team, failure } = await requireTeam(request, env, params);
  if (failure) return failure;
  const { results } = await env.DB.prepare(`
    SELECT u.id, u.display_name AS nombre, m.role AS rol
    FROM memberships m
    JOIN users u ON u.id = m.user_id
    WHERE m.team_id = ? AND u.active = 1
      AND EXISTS (SELECT 1 FROM memberships WHERE team_id = m.team_id AND user_id = ?)
    ORDER BY u.display_name COLLATE NOCASE, u.id
  `).bind(team.id, session.user_id).all();
  // Pending invitations only reach coordination (P4): an integrante's roster
  // response has no pendientes key at all, so the invited addresses stay private.
  if (team.role !== 'coordinador') return json({ ok: true, integrantes: results });
  const { results: pendientes } = await env.DB.prepare(`
    SELECT i.email_normalized AS email, u.display_name AS nombre, i.role AS rol, i.created_at AS creado
    FROM pending_team_invites i
    LEFT JOIN users u ON u.email_normalized = i.email_normalized
    WHERE i.team_id = ?
    ORDER BY i.created_at, i.email_normalized
  `).bind(team.id).all();
  return json({ ok: true, integrantes: results, pendientes });
}

// Check coordination again inside the write so concurrent demotion or
// removal cannot leave a stale authorization capable of changing the roster.
const ACTOR_COORDINATES = `EXISTS (
  SELECT 1 FROM memberships actor JOIN users u ON u.id = actor.user_id
  WHERE actor.team_id = ? AND actor.user_id = ? AND actor.role = 'coordinador' AND u.active = 1
)`;
const OTHER_COORDINATOR = `EXISTS (
  SELECT 1 FROM memberships other JOIN users u ON u.id = other.user_id
  WHERE other.team_id = memberships.team_id AND other.user_id <> memberships.user_id
    AND other.role = 'coordinador' AND u.active = 1
)`;

async function rosterConflict(env, session, team) {
  const current = await findTeam(env, session, team.id);
  if (!current) return notFound();
  if (current.role !== 'coordinador') return notCoordinator();
  return null;
}

export async function invitarIntegrante({ request, env, params, waitUntil }) {
  const { team, session, failure } = await requireTeam(request, env, params, true);
  if (failure) return failure;
  const fields = await readFields(request, ['email', 'rol', 'nombre', 'mensaje']);
  if (fields.failure) return fields.failure;
  const email = normalizeEmail(fields.body.email);
  const role = fields.body.rol;
  const nombre = cleanName(fields.body.nombre);
  const mensaje = typeof fields.body.mensaje === 'string' ? fields.body.mensaje.trim().slice(0, 1000) : '';
  if (!email) return error('Revisá la dirección de email.', 400);
  if (!validRole(role)) return error('Elegí un rol válido.', 400);
  if (nombre && !validName(nombre)) return error('Escribí un nombre de hasta 100 caracteres.', 400);
  if (!mailConfigured(env)) return error('El envío de invitaciones no está disponible.', 503);
  const result = await env.DB.prepare(`
    INSERT INTO pending_team_invites (team_id, email_normalized, role, created_at)
    SELECT ?, ?, ?, ?
    WHERE ${ACTOR_COORDINATES}
      AND NOT EXISTS (
        SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id
        WHERE m.team_id = ? AND u.email_normalized = ?
      )
    ON CONFLICT(team_id, email_normalized) DO UPDATE SET role = excluded.role, created_at = excluded.created_at
  `).bind(team.id, email, role, new Date().toISOString(), team.id, session.user_id, team.id, email).run();
  if (result.meta.changes !== 1) {
    return await rosterConflict(env, session, team) ?? error('Esa persona ya pertenece al equipo.', 409);
  }
  // D3: the invitation link is the current single-use 15-minute access link.
  // D2: the coordinator's optional message and the invited name ride along in
  // the invitation email through the same issuance path as any other link.
  await issueLoginLink(env, {
    email,
    waitUntil,
    context: { nombre, mensaje, equipoNombre: team.name, invitaPor: session.display_name }
  });
  // The coordinator-provided name becomes the provisioned user's display name,
  // without ever replacing a name the person already chose for themselves.
  if (nombre) {
    const provisional = email.split('@')[0].slice(0, 100);
    await env.DB
      .prepare('UPDATE users SET display_name = ? WHERE email_normalized = ? AND display_name = ?')
      .bind(nombre, email, provisional)
      .run();
  }
  return json({ ok: true, mensaje: 'Invitación registrada. La persona tendrá acceso cuando confirme su enlace.' }, 202);
}

async function editarIntegrante({ request, env, params }, remove) {
  const { team, session, failure } = await requireTeam(request, env, params, true);
  if (failure) return failure;
  const fields = await readFields(request, remove ? ['id'] : ['id', 'rol']);
  if (fields.failure) return fields.failure;
  const { id, rol } = fields.body;
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return error('Elegí un integrante válido.', 400);
  if (!remove && !validRole(rol)) return error('Elegí un rol válido.', 400);

  const keepCoordinator = remove || rol !== 'coordinador';
  const result = await env.DB.prepare(`
    ${remove ? 'DELETE FROM memberships' : 'UPDATE memberships SET role = ?'}
    WHERE team_id = ? AND user_id = ? AND ${ACTOR_COORDINATES}
      AND (? = 0 OR role <> 'coordinador' OR ${OTHER_COORDINATOR})
  `).bind(...(remove ? [] : [rol]), team.id, id, team.id, session.user_id, Number(keepCoordinator)).run();
  if (result.meta.changes === 1) return json({ ok: true });
  const conflict = await rosterConflict(env, session, team);
  if (conflict) return conflict;
  const target = await findTeam(env, { user_id: id }, team.id);
  if (!target) return error('Integrante no encontrado.', 404);
  return error('El equipo debe conservar al menos una persona coordinadora.', 409);
}

export const cambiarRolIntegrante = (context) => editarIntegrante(context, false);
export const quitarIntegrante = (context) => editarIntegrante(context, true);
