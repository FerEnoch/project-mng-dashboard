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
