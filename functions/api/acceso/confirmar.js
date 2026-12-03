// POST /api/acceso/confirmar
// Redeems a single-use sign-in link. The challenge is consumed and the session
// is created inside one D1 transaction, so a link works exactly once even if
// two requests arrive together.

import {
  json,
  isSameOrigin,
  readJson,
  isTokenFormat,
  randomToken,
  hashToken,
  sessionCookie,
  clearedSessionCookie,
  listTeams,
  SESSION_TTL_MS
} from '../../_shared/access.mjs';
import { crearAviso } from '../../_shared/avisos.mjs';

const CONSUME_CHALLENGE = `
  UPDATE login_challenges
  SET consumed_at = ?
  WHERE token_hash = ?
    AND consumed_at IS NULL
    AND expires_at > ?
    AND user_id IN (SELECT id FROM users WHERE active = 1)
`;

const CREATE_SESSION = `
  INSERT INTO sessions (id, user_id, token_hash, created_at, expires_at, revoked_at)
  SELECT ?, c.user_id, ?, ?, ?, NULL
  FROM login_challenges c
  WHERE c.token_hash = ? AND c.consumed_at = ? AND c.expires_at > ?
`;

const REJECTED = { ok: false, error: 'El enlace no es válido o ya fue usado.' };

export async function onRequestPost({ request, env }) {
  if (!isSameOrigin(request, env)) return json({ ok: false, error: 'Origen no permitido.' }, 403);

  const parsed = await readJson(request);
  if (!parsed.ok) {
    const tooLarge = parsed.reason === 'too-large';
    return json({ ok: false, error: tooLarge ? 'Solicitud demasiado grande.' : 'Datos inválidos.' }, tooLarge ? 413 : 400);
  }

  const token = parsed.body.token;
  if (!isTokenFormat(token)) return json(REJECTED, 401);

  const now = new Date().toISOString();
  const consumptionId = `consumed:${randomToken(12)}`;
  const sessionToken = randomToken();
  const sessionId = randomToken(16);
  const sessionExpiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  const tokenHash = await hashToken(token);

  const results = await env.DB.batch([
    env.DB.prepare(CONSUME_CHALLENGE).bind(consumptionId, tokenHash, now),
    env.DB.prepare(CREATE_SESSION).bind(
      sessionId,
      await hashToken(sessionToken),
      now,
      sessionExpiresAt,
      tokenHash,
      consumptionId,
      now
    )
  ]);

  if (results[0].meta.changes !== 1 || results[1].meta.changes !== 1) return json(REJECTED, 401);

  const member = await env.DB
    .prepare('SELECT id, display_name FROM users WHERE id = (SELECT user_id FROM sessions WHERE id = ?)')
    .bind(sessionId)
    .first();
  // The member can disappear between the transaction and this lookup; the
  // session is then useless, so it is discarded instead of failing.
  if (!member) return json({ ok: false, error: 'Sesión inválida o vencida.' }, 401, { 'set-cookie': clearedSessionCookie() });
  // The trigger marks exactly the tasks claimed by this redemption, including
  // reservations created while the request was waiting to consume the link.
  const claimed = await env.DB.prepare('SELECT id, title, team_id FROM tasks WHERE assignment_claim = ? AND assignee_id = ?')
    .bind(consumptionId, member.id).all();
  for (const task of claimed.results) {
    await crearAviso(env, { userId: member.id, teamId: task.team_id, task });
  }
  const teams = await listTeams(env, { user_id: member.id });

  return json(
    {
      ok: true,
      nombre: member.display_name,
      equipos: teams.map((team) => ({ id: team.id, nombre: team.name, rol: team.role }))
    },
    200,
    { 'set-cookie': sessionCookie(sessionToken, Math.floor(SESSION_TTL_MS / 1000)) }
  );
}
