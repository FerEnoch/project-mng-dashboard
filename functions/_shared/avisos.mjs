// Assignment notices: the in-app inbox of every member.
//
// A notice is written when a task is assigned or reassigned to somebody. The
// email is sent in the background and never blocks saving the task; if it
// fails, the notice is still there.

import { json, isSameOrigin, readJson, readSession, randomToken, appOrigin } from './access.mjs';

export async function crearAviso(env, { userId, actorId, teamId, task }) {
  if (!userId || userId === actorId) return null;
  const id = `AVS-${randomToken(5).replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase()}`;
  const title = `Te asignaron la tarea ${task.id}`;
  const body = task.title;
  const now = new Date().toISOString();
  await env.DB
    .prepare(
      `INSERT INTO notices (id, user_id, team_id, task_id, kind, title, body, read_at, created_at)
       VALUES (?, ?, ?, ?, 'asignacion', ?, ?, NULL, ?)`
    )
    .bind(id, userId, teamId, task.id, title, body, now)
    .run();
  return { id, title, body, taskId: task.id, userId, teamId, createdAt: now };
}

export async function listarAvisos({ request, env }) {
  const session = await readSession(request, env);
  if (!session) return json({ ok: false, error: 'Sesión inválida o vencida.' }, 401);
  const result = await env.DB
    .prepare(
      `SELECT n.id, n.task_id, n.title, n.body, n.read_at, n.created_at, n.team_id, t.title AS task_title
       FROM notices n
       JOIN tasks t ON t.id = n.task_id
       WHERE n.user_id = ?
       ORDER BY n.created_at DESC, n.id`
    )
    .bind(session.user_id)
    .all();
  return json({
    ok: true,
    avisos: result.results.map((row) => ({
      id: row.id,
      taskId: row.task_id,
      titulo: row.title,
      cuerpo: row.task_title,
      leido: Boolean(row.read_at),
      creado: row.created_at,
      equipo: row.team_id
    }))
  });
}

export async function marcarAvisoLeido({ request, env, params }) {
  if (!isSameOrigin(request, env)) return json({ ok: false, error: 'Origen no permitido.' }, 403);
  const session = await readSession(request, env);
  if (!session) return json({ ok: false, error: 'Sesión inválida o vencida.' }, 401);

  const parsed = await readJson(request);
  if (!parsed.ok) return json({ ok: false, error: 'Datos inválidos.' }, parsed.reason === 'too-large' ? 413 : 400);

  const result = await env.DB
    .prepare('UPDATE notices SET read_at = ? WHERE id = ? AND user_id = ? AND read_at IS NULL')
    .bind(new Date().toISOString(), String(params.aviso ?? ''), session.user_id)
    .run();
  if (result.meta.changes === 0) {
    const existing = await env.DB
      .prepare('SELECT id FROM notices WHERE id = ? AND user_id = ?')
      .bind(String(params.aviso ?? ''), session.user_id)
      .first();
    if (!existing) return json({ ok: false, error: 'Aviso no encontrado.' }, 404);
  }
  return json({ ok: true });
}

export function avisoLink(env) {
  return `${appOrigin(env)}/`;
}
