// POST /api/acceso/solicitar
// Request an email link to sign in, or explicitly start a new team without an
// invitation. The response never reveals whether a link was sent.

import { json, isSameOrigin, readJson, normalizeEmail, issueLoginLink } from '../../_shared/access.mjs';

const GENERIC_MESSAGE =
  'Si esa dirección está invitada, te enviamos un enlace de acceso. Revisá tu correo.';
const BOOTSTRAP_MESSAGE = 'Si el correo puede recibir un enlace de acceso, te lo enviamos. Abrilo para crear tu equipo.';

export async function onRequestPost({ request, env, waitUntil }) {
  if (!isSameOrigin(request, env)) return json({ ok: false, error: 'Origen no permitido.' }, 403);

  const parsed = await readJson(request);
  if (!parsed.ok) {
    const tooLarge = parsed.reason === 'too-large';
    return json({ ok: false, error: tooLarge ? 'Solicitud demasiado grande.' : 'Datos inválidos.' }, tooLarge ? 413 : 400);
  }

  const email = normalizeEmail(parsed.body.email);
  if (!email) return json({ ok: false, error: 'Revisá la dirección de email.' }, 400);
  const bootstrap = parsed.body.crear === true;
  await issueLoginLink(env, { email, bootstrap, waitUntil });
  return json({ ok: true, mensaje: bootstrap ? BOOTSTRAP_MESSAGE : GENERIC_MESSAGE }, 202);
}
