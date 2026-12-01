// Transactional email sender. The API key and sender address come from the
// environment; nothing is logged and no provider error detail leaves here.

export function mailConfigured(env) {
  return Boolean(env.RESEND_API_KEY && env.MAIL_FROM);
}

export async function sendLoginLink(env, { to, link, idempotencyKey }) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'content-type': 'application/json',
      'idempotency-key': idempotencyKey
    },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [to],
      subject: 'Tu acceso al tablero',
      text: [
        'Hola,',
        '',
        'Entrá al tablero con este enlace. Vence en 15 minutos y se puede usar una sola vez.',
        '',
        link,
        '',
        'Si no pediste este acceso, ignorá este mensaje.'
      ].join('\n')
    })
  });
  if (!response.ok) throw new Error('email_delivery_failed');
  return { sent: true };
}

// Invitation link for a pending team invite. It rides on the same single-use
// 15-minute access link as a plain login: the coordinator's optional message
// replaces the standard invitation sentence, and the link is unchanged.
export async function sendInvitationLink(env, { to, link, idempotencyKey, nombre, mensaje, equipoNombre, invitaPor }) {
  const name = typeof nombre === 'string' ? nombre.trim() : '';
  const note = typeof mensaje === 'string' ? mensaje.trim() : '';
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'content-type': 'application/json',
      'idempotency-key': idempotencyKey
    },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [to],
      subject: 'Te invitaron a un equipo del tablero',
      text: [
        `Hola${name ? ` ${name}` : ''},`,
        '',
        `${invitaPor || 'La coordinación'} te invitó a sumarte al equipo ${equipoNombre || 'del tablero'}.`,
        '',
        note || 'Confirmá tu acceso con el enlace de abajo para sumarte al equipo.',
        '',
        'El enlace vence en 15 minutos y se puede usar una sola vez.',
        '',
        link,
        '',
        'Si no esperabas esta invitación, ignorá este mensaje.'
      ].join('\n')
    })
  });
  if (!response.ok) throw new Error('email_delivery_failed');
  return { sent: true };
}

// Assignment notice for the member that received a task.
export async function sendAssignmentNotice(env, { to, taskTitle, teamName, link, idempotencyKey }) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'content-type': 'application/json',
      'idempotency-key': idempotencyKey
    },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [to],
      subject: `Te asignaron una tarea: ${taskTitle}`,
      text: [
        'Hola,',
        '',
        `En ${teamName} te asignaron la tarea ${taskTitle}.`,
        '',
        `Abrila en el tablero: ${link}`,
        '',
        'Si no esperabas este aviso, avisá a tu coordinación.'
      ].join('\n')
    })
  });
  if (!response.ok) throw new Error('email_delivery_failed');
  return { sent: true };
}

// Edit notice for the member whose task was changed by coordination. It has
// its own wording: an edit is not a new assignment.
export async function sendEditNotice(env, { to, taskTitle, teamName, link, idempotencyKey }) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'content-type': 'application/json',
      'idempotency-key': idempotencyKey
    },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [to],
      subject: `Editaron tu tarea: ${taskTitle}`,
      text: [
        'Hola,',
        '',
        `En ${teamName} editaron la tarea ${taskTitle} que tenés a tu cargo.`,
        '',
        `Abrila en el tablero: ${link}`,
        '',
        'Si no esperabas este aviso, avisá a tu coordinación.'
      ].join('\n')
    })
  });
  if (!response.ok) throw new Error('email_delivery_failed');
  return { sent: true };
}

// Deletion notice for the member whose task was removed. There is no link:
// the task no longer exists, so the email only says what happened.
export async function sendDeletionNotice(env, { to, taskTitle, teamName, idempotencyKey }) {
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'content-type': 'application/json',
      'idempotency-key': idempotencyKey
    },
    body: JSON.stringify({
      from: env.MAIL_FROM,
      to: [to],
      subject: `Eliminaron tu tarea: ${taskTitle}`,
      text: [
        'Hola,',
        '',
        `En ${teamName} eliminaron la tarea ${taskTitle} que tenías a tu cargo.`,
        '',
        'Si no esperabas este aviso, avisá a tu coordinación.'
      ].join('\n')
    })
  });
  if (!response.ok) throw new Error('email_delivery_failed');
  return { sent: true };
}
