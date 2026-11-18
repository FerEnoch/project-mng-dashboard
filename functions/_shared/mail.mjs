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

// Assignment notice for the member that received a task.
export async function sendAssignmentNotice(env, { to, taskTitle, taskId, teamName, link, idempotencyKey }) {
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
        `En ${teamName} te asignaron la tarea ${taskId}:`,
        '',
        taskTitle,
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
