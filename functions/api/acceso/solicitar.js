// POST /api/acceso/solicitar
// Issues a single-use sign-in link for a pre-registered member. The response is
// identical for known, unknown and throttled addresses so the endpoint cannot
// be used to discover who belongs to a team.

import {
  json,
  isSameOrigin,
  readJson,
  normalizeEmail,
  randomToken,
  hashToken,
  appOrigin,
  LOGIN_TTL_MS,
  RESEND_COOLDOWN_MS
} from '../../_shared/access.mjs';
import { mailConfigured, sendLoginLink } from '../../_shared/mail.mjs';

const GENERIC_MESSAGE =
  'Si esa dirección está invitada, te enviamos un enlace de acceso. Revisá tu correo.';

const ISSUE_CHALLENGE = `
  INSERT INTO login_challenges (id, user_id, token_hash, issued_at, expires_at, consumed_at, last_issued_at)
  SELECT ?, u.id, ?, ?, ?, NULL, ?
  FROM users u
  WHERE u.email_normalized = ?
    AND u.active = 1
    AND EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id)
    AND NOT EXISTS (SELECT 1 FROM login_challenges c WHERE c.user_id = u.id AND c.last_issued_at > ?)
  ON CONFLICT(user_id) DO UPDATE SET
    id = excluded.id,
    token_hash = excluded.token_hash,
    issued_at = excluded.issued_at,
    expires_at = excluded.expires_at,
    consumed_at = NULL,
    last_issued_at = excluded.last_issued_at
  WHERE login_challenges.last_issued_at <= ?
`;

export async function onRequestPost({ request, env, waitUntil }) {
  if (!isSameOrigin(request, env)) return json({ ok: false, error: 'Origen no permitido.' }, 403);

  const parsed = await readJson(request);
  if (!parsed.ok) {
    const tooLarge = parsed.reason === 'too-large';
    return json({ ok: false, error: tooLarge ? 'Solicitud demasiado grande.' : 'Datos inválidos.' }, tooLarge ? 413 : 400);
  }

  const email = normalizeEmail(parsed.body.email);
  if (!email) return json({ ok: false, error: 'Revisá la dirección de email.' }, 400);

  // Without a configured sender there is no way to deliver the link, so no
  // challenge is created at all.
  if (!mailConfigured(env)) return json({ ok: true, mensaje: GENERIC_MESSAGE }, 202);

  const now = Date.now();
  const issuedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + LOGIN_TTL_MS).toISOString();
  const cutoff = new Date(now - RESEND_COOLDOWN_MS).toISOString();
  const token = randomToken();
  const challengeId = randomToken(16);

  const result = await env.DB
    .prepare(ISSUE_CHALLENGE)
    .bind(challengeId, await hashToken(token), issuedAt, expiresAt, issuedAt, email, cutoff, cutoff)
    .run();

  if (result.meta.changes === 1) {
    const link = `${appOrigin(env)}/acceso#token=${token}`;
    const delivery = sendLoginLink(env, { to: email, link, idempotencyKey: challengeId });
    if (typeof waitUntil === 'function') waitUntil(delivery.catch(() => undefined));
    else await delivery.catch(() => undefined);
  }

  return json({ ok: true, mensaje: GENERIC_MESSAGE }, 202);
}
