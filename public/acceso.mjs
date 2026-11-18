// Access page: request a sign-in link, redeem it, and show the teams the
// signed-in member belongs to. The link token lives in the URL fragment, which
// is never sent to the server, and it is removed from the address bar before
// any request happens.

const $ = (id) => document.getElementById(id);
const requestForm = $('request-form');
const tokenPanel = $('token-panel');
const sessionPanel = $('session-panel');
const feedback = $('feedback');
const teamList = $('team-list');

let pendingToken = null;

function say(message, state = 'ok') {
  feedback.textContent = message;
  feedback.dataset.state = state;
}

async function post(path, body) {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body)
  });
  const payload = await response.json().catch(() => ({}));
  return { response, payload };
}

async function get(path) {
  const response = await fetch(path, { credentials: 'same-origin' });
  const payload = await response.json().catch(() => ({}));
  return { response, payload };
}

function showTeams(nombre, equipos) {
  $('session-name').textContent = nombre ? `Sesión de ${nombre}` : 'Sesión activa';
  teamList.replaceChildren();
  for (const team of equipos) {
    const item = document.createElement('li');
    const name = document.createElement('strong');
    name.textContent = team.nombre;
    const role = document.createElement('span');
    role.className = 'role';
    role.textContent = team.rol === 'coordinador' ? 'Coordinación' : 'Integrante';
    item.append(name, role);
    teamList.append(item);
  }
  sessionPanel.hidden = false;
  tokenPanel.hidden = true;
}

function readTokenFromFragment() {
  const hash = window.location.hash;
  if (!hash) return null;
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const token = params.get('token');
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return token;
}

function offerToken(token) {
  pendingToken = token;
  tokenPanel.hidden = false;
  sessionPanel.hidden = true;
  $('token-title').textContent = 'Confirmá tu acceso';
  $('token-hint').textContent = 'Encontramos un enlace de acceso. Confirmá para entrar.';
  $('confirm-button').focus();
}

// A link opened in the same tab only changes the fragment, so the page reads
// it again instead of expecting a full reload.
window.addEventListener('hashchange', () => {
  const token = readTokenFromFragment();
  if (token) offerToken(token);
});

requestForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = $('email').value.trim();
  if (!email) {
    say('Escribí tu email de trabajo.', 'error');
    return;
  }
  $('request-submit').disabled = true;
  try {
    const { response, payload } = await post('/api/acceso/solicitar', { email });
    if (!response.ok) {
      say(payload.error || 'No pudimos enviar el enlace. Probá de nuevo.', 'error');
      return;
    }
    say(payload.mensaje || 'Si esa dirección está invitada, te enviamos un enlace de acceso.', 'ok');
  } catch {
    say('No pudimos conectar con el servidor. Revisá tu conexión.', 'error');
  } finally {
    $('request-submit').disabled = false;
  }
});

$('confirm-button').addEventListener('click', async () => {
  if (!pendingToken) return;
  $('confirm-button').disabled = true;
  try {
    const { response, payload } = await post('/api/acceso/confirmar', { token: pendingToken });
    if (!response.ok) {
      say(payload.error || 'El enlace no es válido o ya fue usado. Pedí uno nuevo.', 'error');
      $('token-hint').textContent = 'Este enlace ya no sirve. Pedí uno nuevo.';
      return;
    }
    pendingToken = null;
    say('Acceso confirmado.', 'ok');
    showTeams(payload.nombre, payload.equipos || []);
  } catch {
    say('No pudimos confirmar el acceso. Probá de nuevo.', 'error');
  } finally {
    $('confirm-button').disabled = false;
  }
});

$('restart-button').addEventListener('click', () => {
  pendingToken = null;
  tokenPanel.hidden = true;
  $('email').focus();
});

$('sign-out').addEventListener('click', async () => {
  await post('/api/acceso/salir', {}).catch(() => undefined);
  sessionPanel.hidden = true;
  teamList.replaceChildren();
  say('Cerraste sesión.', 'ok');
});

async function restoreSession() {
  try {
    const { response, payload } = await get('/api/equipos');
    if (response.ok && payload.ok) showTeams(payload.nombre, payload.equipos || []);
  } catch {
    // Without a session there is nothing to restore; the form stays available.
  }
}

pendingToken = readTokenFromFragment();
if (pendingToken) {
  offerToken(pendingToken);
} else {
  restoreSession();
}
