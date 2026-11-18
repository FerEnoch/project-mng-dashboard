// POST /api/acceso/salir
// Revokes the current session and clears its cookie.

import { json, isSameOrigin, hashToken, parseCookies, clearedSessionCookie, SESSION_COOKIE } from '../../_shared/access.mjs';

export async function onRequestPost({ request, env }) {
  if (!isSameOrigin(request, env)) return json({ ok: false, error: 'Origen no permitido.' }, 403);

  const token = parseCookies(request.headers.get('cookie'))[SESSION_COOKIE];
  if (token) {
    await env.DB
      .prepare('UPDATE sessions SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL')
      .bind(new Date().toISOString(), await hashToken(token))
      .run();
  }

  return json({ ok: true }, 200, { 'set-cookie': clearedSessionCookie() });
}
