// Assignment and edit notices: the in-app inbox of every member.
//
// A notice is written when a task is assigned, reassigned or edited. Notices
// are ephemeral: opening one deletes it, and the inbox only lists what the
// member has not seen yet. The email is sent in the background and never
// blocks saving the task; if it fails, the notice is still there.

import { json, isSameOrigin, readJson, readSession, randomToken } from './access.mjs';

export async function crearAviso(env, { userId, actorId, teamId, task, kind = 'asignacion' }) {
  if (!userId || userId === actorId) return null;
  const id = `AVS-${randomToken(5).replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase()}`;
  // S13: the notice addresses the member by the task's title, never by its id.
  const title = `${kind === 'edicion' ? 'Editaron' : 'Te asignaron'} la tarea ${task.title}`;
  const body = task.title;
  const now = new Date().toISOString();
  await env.DB
    .prepare(
      `INSERT INTO notices (id, user_id, team_id, task_id, kind, title, body, read_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`
    )
    .bind(id, userId, teamId, task.id, kind, title, body, now)
    .run();
  return { id, title, body, taskId: task.id, userId, teamId, kind, createdAt: now };
}

export async function listarAvisos({ request, env }) {
  const session = await readSession(request, env);
  if (!session) return json({ ok: false, error: 'Sesión inválida o vencida.' }, 401);
  // Only unseen notices: opening one removes it, and a legacy read notice
  // no longer belongs in the inbox.
  const result = await env.DB
    .prepare(
      `SELECT n.id, n.task_id, n.title, n.body, n.read_at, n.created_at, n.team_id, t.title AS task_title
       FROM notices n
       JOIN tasks t ON t.id = n.task_id
       WHERE n.user_id = ? AND n.read_at IS NULL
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

// Opening a notice removes it: the inbox is a "not seen yet" signal, not an
// archive. Nobody can delete another member's notice.
export async function eliminarAviso({ request, env, params }) {
  if (!isSameOrigin(request, env)) return json({ ok: false, error: 'Origen no permitido.' }, 403);
  const session = await readSession(request, env);
  if (!session) return json({ ok: false, error: 'Sesión inválida o vencida.' }, 401);

  const result = await env.DB
    .prepare('DELETE FROM notices WHERE id = ? AND user_id = ?')
    .bind(String(params.aviso ?? ''), session.user_id)
    .run();
  if (result.meta.changes === 0) return json({ ok: false, error: 'Aviso no encontrado.' }, 404);
  return json({ ok: true });
}
