// Task endpoints. Reads are scoped to the signed-in member's team; writes
// follow the agreed rules: coordination manages the board, and a member may
// only change the status of a task assigned to them.

import { json, readJson, readSession, findTeam, randomToken, appOrigin, normalizeEmail } from './access.mjs';
import { crearAviso } from './avisos.mjs';
import { mailConfigured, sendAssignmentNotice, sendEditNotice, sendDeletionNotice } from './mail.mjs';

export const ESTADOS = ['pendiente', 'en curso', 'en revision', 'completada', 'cancelada'];
export const PRIORIDADES = ['baja', 'media', 'alta'];
const MAX_TASK_BODY = 8192;

const SELECT_TASKS = `
  SELECT t.id, t.title, t.description, t.status, t.priority, t.due_date, t.created_at, t.updated_at,
         t.assignee_id, u.display_name AS assignee_name, t.pending_assignee_email, p.display_name AS pending_name
  FROM tasks t
  LEFT JOIN users u ON u.id = t.assignee_id
  LEFT JOIN users p ON p.email_normalized = t.pending_assignee_email
  WHERE t.team_id = ?
  ORDER BY t.created_at, t.id`;

const SELECT_TASK = `
  SELECT t.id, t.title, t.description, t.status, t.priority, t.due_date, t.created_at, t.updated_at,
         t.assignee_id, u.display_name AS assignee_name, t.pending_assignee_email, p.display_name AS pending_name
  FROM tasks t
  LEFT JOIN users u ON u.id = t.assignee_id
  LEFT JOIN users p ON p.email_normalized = t.pending_assignee_email
  WHERE t.id = ? AND t.team_id = ?`;

function taskView(row, coordinator = false) {
  return {
    ...(coordinator && row.pending_assignee_email ? { responsablePendiente: { email: row.pending_assignee_email, nombre: row.pending_name } } : {}),
    id: row.id,
    titulo: row.title,
    descripcion: row.description,
    estado: row.status,
    prioridad: row.priority,
    responsable: row.assignee_id ? { id: row.assignee_id, nombre: row.assignee_name } : null,
    vencimiento: row.due_date,
    creado: row.created_at,
    actualizado: row.updated_at
  };
}

async function requireTeam(request, env, params) {
  const session = await readSession(request, env);
  if (!session) return { failure: json({ ok: false, error: 'Sesión inválida o vencida.' }, 401) };
  const team = await findTeam(env, session, params.equipo);
  if (!team) return { failure: json({ ok: false, error: 'Equipo no encontrado.' }, 404) };
  return { session, team };
}

function isCoordinator(team) {
  return team.role === 'coordinador';
}

function readTitle(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function readDescription(value) {
  return typeof value === 'string' ? value.trim().slice(0, 4000) : '';
}

function readDueDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const [year, month, day] = value.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  if (Number.isNaN(parsed.getTime())) return undefined;
  // Reject dates that do not exist, such as 2026-02-30.
  if (parsed.getUTCFullYear() !== year || parsed.getUTCMonth() !== month - 1 || parsed.getUTCDate() !== day) return undefined;
  return value;
}

// A responsible member must belong to the same team. Returns the member id, or
// undefined when the value does not resolve.
async function resolveAssignee(env, teamId, value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string') return undefined;
  const key = value.trim();
  if (!key) return null;
  const member = await env.DB
    .prepare(
      `SELECT u.id FROM users u
       JOIN memberships m ON m.user_id = u.id
       WHERE m.team_id = ? AND (u.id = ? OR u.email_normalized = ?)`
    )
    .bind(teamId, key, key.toLowerCase())
    .first();
  return member ? member.id : undefined;
}

async function resolveReservation(env, teamId, value) {
  const id = await resolveAssignee(env, teamId, value);
  if (id !== undefined) return { id, email: null };
  const email = normalizeEmail(value);
  if (!email) return undefined;
  const invite = await env.DB.prepare('SELECT 1 AS present FROM pending_team_invites WHERE team_id = ? AND email_normalized = ?').bind(teamId, email).first();
  return invite ? { id: null, email } : undefined;
}

// The member affected by a task write gets an in-app notice and, when a
// sender is configured, an email. The email never blocks saving the task.
async function notifyMember(env, { userId, teamId, teamName, task, kind, waitUntil, sendEmail }) {
  const notice = await crearAviso(env, { userId, teamId, task, kind });
  if (!notice) return notice;
  const member = await env.DB.prepare('SELECT email_normalized FROM users WHERE id = ?').bind(userId).first();
  if (!member || !mailConfigured(env)) return notice;
  const delivery = sendEmail(env, {
    to: member.email_normalized,
    taskTitle: task.title,
    teamName,
    link: `${appOrigin(env)}/`,
    idempotencyKey: notice.id
  });
  if (typeof waitUntil === 'function') waitUntil(delivery.catch(() => undefined));
  else await delivery.catch(() => undefined);
  return notice;
}

async function notifyAssignee(env, { userId, actorId, teamId, teamName, task, waitUntil }) {
  if (!userId || userId === actorId) return null;
  return notifyMember(env, { userId, teamId, teamName, task, kind: 'asignacion', waitUntil, sendEmail: sendAssignmentNotice });
}

async function notifyEdit(env, { userId, actorId, teamId, teamName, task, waitUntil }) {
  if (!userId || userId === actorId) return null;
  return notifyMember(env, { userId, teamId, teamName, task, kind: 'edicion', waitUntil, sendEmail: sendEditNotice });
}

// S10: a deletion has no in-app notice -- the cascade of 0003_avisos.sql
// removes the task's avisos with the task -- so the assignee learns by email
// alone. There is no link either, because the task no longer exists.
async function notifyDeletion(env, { userId, actorId, teamName, taskTitle, waitUntil }) {
  if (!userId || userId === actorId) return;
  const member = await env.DB.prepare('SELECT email_normalized FROM users WHERE id = ?').bind(userId).first();
  if (!member || !mailConfigured(env)) return;
  const delivery = sendDeletionNotice(env, {
    to: member.email_normalized,
    taskTitle,
    teamName,
    idempotencyKey: `DEL-${randomToken(5).replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase()}`
  });
  if (typeof waitUntil === 'function') waitUntil(delivery.catch(() => undefined));
  else await delivery.catch(() => undefined);
}

export async function listarTareas({ request, env, params }) {
  const context = await requireTeam(request, env, params);
  if (context.failure) return context.failure;
  const result = await env.DB.prepare(SELECT_TASKS).bind(context.team.id).all();
  return json({ ok: true, tareas: result.results.map(row => taskView(row, isCoordinator(context.team))) });
}

export async function crearTarea({ request, env, params, waitUntil }) {
  const context = await requireTeam(request, env, params);
  if (context.failure) return context.failure;
  if (!isCoordinator(context.team)) {
    return json({ ok: false, error: 'Sólo la coordinación puede crear tareas.' }, 403);
  }

  const parsed = await readJson(request, MAX_TASK_BODY);
  if (!parsed.ok) {
    const tooLarge = parsed.reason === 'too-large';
    return json({ ok: false, error: tooLarge ? 'La tarea es demasiado grande.' : 'Datos inválidos.' }, tooLarge ? 413 : 400);
  }
  const body = parsed.body;
  const allowed = ['titulo', 'descripcion', 'prioridad', 'responsable', 'vencimiento'];
  if (Object.keys(body).some((key) => !allowed.includes(key))) {
    return json({ ok: false, error: 'Datos inválidos.' }, 400);
  }

  const title = readTitle(body.titulo);
  if (!title || title.length > 200) {
    return json({ ok: false, error: 'La tarea necesita un título de hasta 200 caracteres.' }, 400);
  }
  const priority = body.prioridad === undefined ? 'media' : body.prioridad;
  if (!PRIORIDADES.includes(priority)) return json({ ok: false, error: 'La prioridad no es válida.' }, 400);
  const dueDate = readDueDate(body.vencimiento);
  if (dueDate === undefined) return json({ ok: false, error: 'La fecha de vencimiento no es válida.' }, 400);
  const reservation = await resolveReservation(env, context.team.id, body.responsable);
  if (reservation === undefined) {
    return json({ ok: false, error: 'La persona responsable no pertenece al equipo.' }, 400);
  }

  const { id: assigneeId, email: pendingEmail } = reservation;
  const now = new Date().toISOString();
  const id = `TSK-${randomToken(5).replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase()}`;
  await env.DB
    .prepare(
      `INSERT INTO tasks (id, team_id, title, description, status, priority, assignee_id, created_by, due_date, created_at, updated_at, pending_assignee_email)
       VALUES (?, ?, ?, ?, 'pendiente', ?, ?, ?, ?, ?, ?, ?)`
    )
    .bind(
      id,
      context.team.id,
      title,
      readDescription(body.descripcion),
      priority,
      assigneeId,
      context.session.user_id,
      dueDate,
      now,
      now,
      pendingEmail
    )
    .run();

  const created = await env.DB.prepare(SELECT_TASK).bind(id, context.team.id).first();
  await notifyAssignee(env, {
    userId: created.assignee_id,
    actorId: context.session.user_id,
    teamId: context.team.id,
    teamName: context.team.name,
    task: { id: created.id, title: created.title },
    waitUntil
  });
  return json({ ok: true, tarea: taskView(created, true) }, 201);
}

export async function actualizarTarea({ request, env, params, waitUntil }) {
  const context = await requireTeam(request, env, params);
  if (context.failure) return context.failure;

  const current = await env.DB.prepare(SELECT_TASK).bind(params.tarea, context.team.id).first();
  if (!current) return json({ ok: false, error: 'Tarea no encontrada.' }, 404);

  const coordinator = isCoordinator(context.team);
  const ownTask = current.assignee_id === context.session.user_id;
  if (!coordinator && !ownTask) {
    return json({ ok: false, error: 'Sólo podés actualizar las tareas que tenés asignadas.' }, 403);
  }

  const parsed = await readJson(request, MAX_TASK_BODY);
  if (!parsed.ok) {
    const tooLarge = parsed.reason === 'too-large';
    return json({ ok: false, error: tooLarge ? 'La tarea es demasiado grande.' : 'Datos inválidos.' }, tooLarge ? 413 : 400);
  }
  const body = parsed.body;
  const allowed = coordinator
    ? ['titulo', 'descripcion', 'estado', 'prioridad', 'responsable', 'vencimiento']
    : ['estado'];
  const rejected = Object.keys(body).filter((key) => !allowed.includes(key));
  if (rejected.length > 0) {
    return json({ ok: false, error: 'No podés modificar esos campos.' }, 403);
  }

  const title = 'titulo' in body ? readTitle(body.titulo) : current.title;
  if (!title || title.length > 200) {
    return json({ ok: false, error: 'La tarea necesita un título de hasta 200 caracteres.' }, 400);
  }
  const description = 'descripcion' in body ? readDescription(body.descripcion) : current.description;
  const status = 'estado' in body ? body.estado : current.status;
  if (!ESTADOS.includes(status)) return json({ ok: false, error: 'El estado no es válido.' }, 400);
  const priority = 'prioridad' in body ? body.prioridad : current.priority;
  if (!PRIORIDADES.includes(priority)) return json({ ok: false, error: 'La prioridad no es válida.' }, 400);
  const dueDate = 'vencimiento' in body ? readDueDate(body.vencimiento) : current.due_date;
  if (dueDate === undefined) return json({ ok: false, error: 'La fecha de vencimiento no es válida.' }, 400);
  const touchesAssignee = 'responsable' in body;
  const reservation = touchesAssignee ? await resolveReservation(env, context.team.id, body.responsable) : null;
  if (reservation === undefined) {
    return json({ ok: false, error: 'La persona responsable no pertenece al equipo.' }, 400);
  }

  const now = new Date().toISOString();
  const assignmentSet = touchesAssignee ? ', assignee_id = ?, pending_assignee_email = ?, assignment_claim = NULL' : '';
  const assignmentArgs = touchesAssignee ? [reservation.id, reservation.email] : [];
  await env.DB.prepare(`UPDATE tasks SET title = ?, description = ?, status = ?, priority = ?${assignmentSet}, due_date = ?, updated_at = ? WHERE id = ? AND team_id = ?`).bind(title, description, status, priority, ...assignmentArgs, dueDate, now, params.tarea, context.team.id).run();

  const updated = await env.DB.prepare(SELECT_TASK).bind(params.tarea, context.team.id).first();
  const reassigned = 'responsable' in body && updated.assignee_id && updated.assignee_id !== current.assignee_id;
  // S2: only a material content change counts as an edit. A PATCH that only
  // changes the status, or that changes nothing, never notifies.
  const materialEdit = title !== current.title
    || description !== current.description
    || priority !== current.priority
    || dueDate !== current.due_date;
  if (reassigned) {
    await notifyAssignee(env, {
      userId: updated.assignee_id,
      actorId: context.session.user_id,
      teamId: context.team.id,
      teamName: context.team.name,
      task: { id: updated.id, title: updated.title },
      waitUntil
    });
  } else if (coordinator && !ownTask && materialEdit) {
    // A coordinator edit that changes the task's content informs the assignee
    // with its own notice and email; a status-only change, a no-op edit and
    // the assignee's own status change never notify.
    await notifyEdit(env, {
      userId: updated.assignee_id,
      actorId: context.session.user_id,
      teamId: context.team.id,
      teamName: context.team.name,
      task: { id: updated.id, title: updated.title },
      waitUntil
    });
  }
  return json({ ok: true, tarea: taskView(updated, coordinator) });
}

// Coordination clears tasks off the board in any status (D1). The delete is
// a hard delete: the notices cascade of 0003_avisos.sql removes the task's
// avisos, so the assignee is told by email alone (S10), without a link to a
// task that no longer exists.
export async function eliminarTarea({ request, env, params, waitUntil }) {
  const context = await requireTeam(request, env, params);
  if (context.failure) return context.failure;

  const current = await env.DB.prepare(SELECT_TASK).bind(params.tarea, context.team.id).first();
  if (!current) return json({ ok: false, error: 'Tarea no encontrada.' }, 404);
  if (!isCoordinator(context.team)) {
    return json({ ok: false, error: 'Sólo la coordinación puede eliminar tareas.' }, 403);
  }

  await env.DB
    .prepare('DELETE FROM tasks WHERE id = ? AND team_id = ?')
    .bind(params.tarea, context.team.id)
    .run();
  await notifyDeletion(env, {
    userId: current.assignee_id,
    actorId: context.session.user_id,
    teamName: context.team.name,
    taskTitle: current.title,
    waitUntil
  });
  return json({ ok: true });
}
