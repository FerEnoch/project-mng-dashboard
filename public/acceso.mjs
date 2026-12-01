// The email token is kept in the fragment (never sent to the server) and
// removed from the address bar before making any requests.
import { loadSession, roleLabel, selectSessionTeam, teamBoardUrl } from './board-api.mjs';

const $ = (id) => document.getElementById(id);
const entryPanel = $('entry-panel');
const tokenPanel = $('token-panel');
const sessionPanel = $('session-panel');
const teamList = $('team-list');
const feedback = $('feedback');
const createForm = $('create-team-form');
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
  return { response, payload: await response.json().catch(() => ({})) };
}

function showTeams(session, moveFocus = false) {
  const { nombre, equipos } = session;
  const params = new URLSearchParams(window.location.search);
  const chosen = selectSessionTeam(session, params.get('equipo'));
  $('session-title').textContent = equipos.length ? 'Elegí tu equipo' : 'Creá tu primer equipo';
  $('session-name').textContent = nombre ? `Sesión de ${nombre}` : 'Sesión activa';
  teamList.replaceChildren();
  for (const team of equipos) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.className = 'team-option';
    link.href = teamBoardUrl(team.id);
    if (team === chosen) link.setAttribute('aria-current', 'true');
    const name = document.createElement('strong');
    name.textContent = team.nombre;
    const role = document.createElement('span');
    role.className = 'role-badge';
    role.dataset.role = team.rol;
    role.textContent = roleLabel(team.rol);
    link.append(name, role);
    item.append(link);
    teamList.append(item);
  }
  createForm.reset();
  $('display-name').value = nombre;
  $('start-team').open = !equipos.length || params.has('crear');
  tokenPanel.hidden = entryPanel.hidden = true;
  sessionPanel.hidden = false;
  if (moveFocus) ($('start-team').open ? $('team-name') : $('session-title')).focus();
}

function readTokenFromFragment() {
  if (!window.location.hash) return null;
  const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
  return token;
}

function offerToken(token) {
  pendingToken = token;
  entryPanel.hidden = sessionPanel.hidden = true;
  tokenPanel.hidden = false;
  $('token-hint').textContent = 'Encontramos un enlace de acceso. Confirmá para entrar. Si empezaste sin invitación, después creás tu equipo.';
  $('confirm-button').focus();
}

// An email link opened in the same tab may only change the fragment.
window.addEventListener('hashchange', () => {
  const token = readTokenFromFragment();
  if (token) offerToken(token);
});

$('request-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = $('email').value.trim();
  if (!email) {
    say('Escribí tu email de trabajo.', 'error');
    $('email').focus();
    return;
  }
  const bootstrap = event.submitter === $('start-submit');
  $('request-submit').disabled = $('start-submit').disabled = true;
  try {
    const { response, payload } = await post('/api/acceso/solicitar', bootstrap ? { email, crear: true } : { email });
    if (!response.ok) {
      say(payload.error || 'No pudimos enviar el enlace. Probá de nuevo.', 'error');
      return;
    }
    say(payload.mensaje || 'Revisá tu correo para continuar.');
  } catch {
    say('No pudimos conectar con el servidor. Revisá tu conexión.', 'error');
  } finally {
    $('request-submit').disabled = $('start-submit').disabled = false;
  }
});

$('confirm-button').addEventListener('click', async () => {
  if (!pendingToken) return;
  $('confirm-button').disabled = $('restart-button').disabled = true;
  try {
    const { response, payload } = await post('/api/acceso/confirmar', { token: pendingToken });
    if (!response.ok) {
      say(payload.error || 'El enlace no es válido o ya fue usado. Pedí uno nuevo.', 'error');
      $('token-hint').textContent = 'Este enlace ya no sirve. Pedí uno nuevo.';
      return;
    }
    pendingToken = null;
    const session = await loadSession().catch(() => null);
    showTeams(session ?? { nombre: payload.nombre ?? '', equipos: payload.equipos ?? [] }, true);
    say('Acceso confirmado.');
  } catch {
    say('No pudimos confirmar el acceso. Probá de nuevo.', 'error');
  } finally {
    $('confirm-button').disabled = $('restart-button').disabled = false;
  }
});

$('restart-button').addEventListener('click', () => {
  pendingToken = null;
  tokenPanel.hidden = true;
  entryPanel.hidden = false;
  say('');
  $('email').focus();
});

createForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const submit = $('create-team-submit');
  submit.disabled = $('sign-out').disabled = true;
  try {
    const { response, payload } = await post('/api/equipos', Object.fromEntries(new FormData(createForm)));
    if (!response.ok || !payload.equipo?.id) {
      say(payload.error || 'No pudimos crear el equipo. Probá de nuevo.', 'error');
      return;
    }
    window.location.assign(teamBoardUrl(payload.equipo.id));
  } catch {
    say('No pudimos conectar con el servidor. Revisá tu conexión.', 'error');
  } finally {
    submit.disabled = $('sign-out').disabled = false;
  }
});

$('sign-out').addEventListener('click', async () => {
  try {
    const { response } = await post('/api/acceso/salir', {});
    if (!response.ok) throw new Error('logout failed');
    sessionPanel.hidden = true;
    entryPanel.hidden = false;
    teamList.replaceChildren();
    $('email').focus();
    say('Cerraste sesión.');
  } catch {
    say('No pudimos cerrar la sesión. Probá de nuevo.', 'error');
  }
});

const token = readTokenFromFragment();
if (token) {
  offerToken(token);
} else {
  loadSession().then(session => {
    if (session && !pendingToken) showTeams(session);
  }).catch(() => undefined);
}
