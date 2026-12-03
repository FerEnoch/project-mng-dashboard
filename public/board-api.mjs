// API-backed data source for the board. It exposes the same surface as the
// fixture model in `board-state.mjs`, plus live-only coordination actions.
// The server decides what each member can read and update.
import { BREAKPOINT, navigation } from './board-state.mjs';

const ETIQUETAS = {
  pendiente: 'Por hacer',
  'en curso': 'En curso',
  'en revision': 'En revisión',
  completada: 'Hecha',
  cancelada: 'Cancelada'
};
const ESTADO_POR_ETIQUETA = Object.fromEntries(Object.entries(ETIQUETAS).map(([estado, etiqueta]) => [etiqueta, estado]));
export const PRIORIDADES = { baja: 'Baja', media: 'Media', alta: 'Alta' };

function initialsOf(name) {
  return String(name || '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');
}

export function toTask(row, teamId) {
  return {
    id: row.id,
    title: row.titulo,
    ownerId: row.responsable?.id ?? null,
    owner: row.responsable?.nombre ?? row.responsablePendiente?.nombre ?? row.responsablePendiente?.email ?? 'Sin asignar',
    initials: initialsOf(row.responsable?.nombre ?? row.responsablePendiente?.nombre ?? row.responsablePendiente?.email),
    pendingEmail: row.responsablePendiente?.email ?? null,
    assignmentState: row.responsablePendiente ? 'pendiente de confirmación' : row.responsable ? 'asignada' : null,
    status: ETIQUETAS[row.estado] ?? row.estado,
    priority: PRIORIDADES[row.prioridad] ?? row.prioridad,
    due: row.vencimiento ?? '',
    description: row.descripcion ?? '',
    teamId
  };
}

// Returns the signed-in member with their teams, or null when there is no
// session (the board then stays in demo mode).
export async function loadSession() {
  const response = await fetch('/api/equipos', { credentials: 'same-origin' });
  if (!response.ok) return null;
  const payload = await response.json().catch(() => ({}));
  if (!payload.ok || !Array.isArray(payload.equipos)) return null;
  return { id: payload.id ?? null, nombre: payload.nombre ?? '', equipos: payload.equipos };
}

// One guard per live tab, shared across team switches. A confirmed identity
// change stays latched; an unavailable session check is never proof of a change.
export function createSessionGuard(memberId, onChange) {
  let changed = false;
  return {
    get changed() { return changed; },
    async revalidate() {
      if (changed) return 'changed';
      const current = await loadSession().catch(() => null);
      if (!changed && current?.id && current.id !== memberId) {
        changed = true;
        onChange?.();
      }
      if (changed) return 'changed';
      return current?.id ? 'current' : 'unavailable';
    }
  };
}

export const roleLabel = role => role === 'coordinador' ? 'Coordinación' : 'Integrante';
const teamKey = id => `norte:equipo:${id}`;

export function selectSessionTeam(session, queryId, storage) {
  const fromQuery = session.equipos.find(team => team.id === queryId);
  if (fromQuery) return fromQuery;
  let stored;
  try {
    if (session.id) stored = (storage ?? globalThis.localStorage)?.getItem(teamKey(session.id));
  } catch {
    // A blocked or unavailable device store does not prevent access.
  }
  return session.equipos.find(team => team.id === stored) ?? session.equipos[0] ?? null;
}

export function rememberSessionTeam(session, teamId, storage) {
  if (!session.id || !session.equipos.some(team => team.id === teamId)) return;
  try {
    (storage ?? globalThis.localStorage)?.setItem(teamKey(session.id), teamId);
  } catch {
    // The URL still preserves a selection when device storage is blocked.
  }
}

export function teamBoardUrl(teamId) {
  return `./tablero?${new URLSearchParams({ vista: 'mis-tareas', equipo: teamId })}`;
}

export async function createApiBoard(width, { equipo, member, sessionGuard = createSessionGuard(member.id) }) {
  const desktop = width > BREAKPOINT;
  const state = {
    me: { id: member.id, name: member.name },
    team: { id: equipo.id, name: equipo.nombre, role: equipo.rol },
    tasks: [],
    notices: [],
    notice: null,
    view: desktop ? 'team' : 'my',
    selectedTaskId: null
  };

  const teamPath = `/api/equipos/${encodeURIComponent(state.team.id)}`;
  const teamTasks = () => state.tasks.filter((task) => task.teamId === state.team.id);
  const visible = () => teamTasks().filter((task) => state.view === 'team' || (state.view === 'my' && task.ownerId === state.me.id));

  async function load() {
    const response = await fetch(`/api/equipos/${encodeURIComponent(state.team.id)}/tareas`, { credentials: 'same-origin' });
    if (!response.ok) throw new Error('No se pudo cargar el tablero.');
    const payload = await response.json().catch(() => ({}));
    state.tasks = (payload.tareas ?? []).map((row) => toTask(row, state.team.id));
    if (!visible().some((task) => task.id === state.selectedTaskId)) {
      state.selectedTaskId = desktop
        ? (visible().find((task) => task.ownerId !== state.me.id) ?? visible()[0])?.id ?? null
        : null;
    }
    await loadNotices();
  }

  async function loadNotices() {
    const response = await fetch('/api/avisos', { credentials: 'same-origin' });
    if (!response.ok) return;
    const payload = await response.json().catch(() => ({}));
    state.notices = payload.avisos ?? [];
    state.notice = state.notices.find((notice) => !notice.leido) ?? state.notices[0] ?? null;
  }

  async function mutateRoster(method, fields) {
    const response = await fetch(`${teamPath}/integrantes`, {
      method,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(fields)
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) return { ok: false, message: payload.error ?? 'No pudimos guardar el cambio. Probá de nuevo.' };
    return { ok: true, message: payload.mensaje };
  }

  async function updateProfile(nombreVisible) {
    const access = await sessionGuard.revalidate();
    if (sessionGuard.changed) return { ok: false, sessionChanged: true };
    if (access !== 'current') return { ok: false, message: 'No pudimos verificar tu sesión. Probá de nuevo.' };
    const response = await fetch('/api/perfil', {
      method: 'PATCH',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ nombreVisible })
    });
    if (response.status === 403) await sessionGuard.revalidate();
    const payload = await response.json().catch(() => ({}));
    if (sessionGuard.changed) return { ok: false, sessionChanged: true };
    if (!response.ok) return { ok: false, message: payload.error ?? 'No pudimos guardar el cambio. Probá de nuevo.' };
    state.me.name = payload.nombre;
    return { ok: true, nombre: payload.nombre };
  }

  async function writeTask(path, method, fields, fallback) {
    const access = await sessionGuard.revalidate();
    if (sessionGuard.changed) return { ok: false, sessionChanged: true };
    if (access !== 'current') return { ok: false, message: 'No pudimos verificar tu sesión. Probá de nuevo.' };
    const response = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(fields)
    });
    // The shared cookie can change after preflight. Keep a genuine denial
    // unchanged, but surface a now-confirmed account switch instead.
    if (response.status === 403) await sessionGuard.revalidate();
    const payload = await response.json().catch(() => ({}));
    if (sessionGuard.changed) return { ok: false, sessionChanged: true };
    return response.ok ? { ok: true, payload } : { ok: false, message: payload.error ?? fallback };
  }

  await load();

  return {
    isLive: true,
    canCreateTasks: equipo.rol === 'coordinador',
    // S1: roster removals and profile changes mutate team data server-side;
    // the page reloads tasks and notices through this instead of a full reload.
    refresh: () => load(),
    // S8: the visible-tab notice poll refreshes avisos without touching tasks.
    refreshNotices: () => loadNotices(),
    async loadMembers() {
      const response = await fetch(`${teamPath}/integrantes`, { credentials: 'same-origin' });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !Array.isArray(payload.integrantes)) {
        return { ok: false, message: payload.error ?? 'No pudimos cargar los responsables. Cerrá el formulario y probá de nuevo.' };
      }
      // Pending invitees only exist for coordination; the server omits the
      // field entirely for integrantes.
      return { ok: true, members: payload.integrantes, pendientes: payload.pendientes ?? [] };
    },
    inviteMember: fields => mutateRoster('POST', fields),
    changeMemberRole: fields => mutateRoster('PATCH', fields),
    removeMember: id => mutateRoster('DELETE', { id }),
    updateProfile,
    async createTask(fields) {
      const result = await writeTask(`${teamPath}/tareas`, 'POST', fields, 'No pudimos guardar la tarea. Probá de nuevo.');
      if (!result.ok) return result;
      const created = toTask(result.payload.tarea, state.team.id);
      state.tasks.push(created);
      return { ok: true, id: created.id, message: `Tarea «${created.title}» creada.` };
    },
    // Coordinator edit: saves through the existing PATCH and refreshes the
    // stored task so the board reflects the change without a reload.
    async editTask(id, fields) {
      const result = await writeTask(`${teamPath}/tareas/${encodeURIComponent(id)}`, 'PATCH', fields, 'No se pudo actualizar la tarea.');
      if (!result.ok) return result;
      const updated = toTask(result.payload.tarea, state.team.id);
      state.tasks = state.tasks.map((item) => (item.id === updated.id ? updated : item));
      return { ok: true, id: updated.id, message: `Tarea «${updated.title}» actualizada.` };
    },
    // Coordination clears tasks off the team board in any status (D1). The
    // client guard mirrors the server rules so a refused delete never leaves
    // the page; a successful delete refreshes the board without a reload.
    async deleteTask(id) {
      const task = teamTasks().find((item) => item.id === id);
      if (!task) return { ok: false, message: 'No se encontró la tarea en este equipo.' };
      if (state.team.role !== 'coordinador') return { ok: false, message: 'Sólo la coordinación puede eliminar tareas.' };
      const result = await writeTask(`${teamPath}/tareas/${encodeURIComponent(id)}`, 'DELETE', undefined, 'No se pudo eliminar la tarea.');
      if (!result.ok) return result;
      state.tasks = state.tasks.filter((item) => item.id !== id);
      if (state.selectedTaskId === id) state.selectedTaskId = null;
      return { ok: true, message: `Tarea «${task.title}» eliminada del tablero.` };
    },
    snapshot: () => structuredClone(state),
    visibleTasks: () => structuredClone(visible()),
    selectedTask: () => structuredClone(visible().find((task) => task.id === state.selectedTaskId) ?? null),
    navigate(view) {
      if (!Object.hasOwn(navigation, view)) return false;
      state.view = view;
      state.selectedTaskId = desktop ? (visible().find((task) => task.ownerId !== state.me.id) ?? visible()[0])?.id ?? null : null;
      return true;
    },
    selectTask(id) {
      if (id !== null && !visible().some((task) => task.id === id)) return false;
      state.selectedTaskId = id;
      return true;
    },
    // "Ver en mis tareas": checks the target view instead of the current one,
    // so the guard never blocks a task you own and never forces a foreign
    // task into My tasks. Works on desktop detail and mobile cards.
    openMyTask(id) {
      if (!teamTasks().some((task) => task.id === id && task.ownerId === state.me.id)) return false;
      state.view = 'my';
      state.selectedTaskId = id;
      return true;
    },
    openAssignment() {},
    async openNotice(noticeId) {
      const target = state.notices.find((notice) => notice.id === noticeId);
      if (!target) return;
      // Notices are ephemeral: opening one removes it instead of marking it
      // read. The inbox only keeps what the member has not seen yet.
      let confirmed = false;
      try {
        const response = await fetch(`/api/avisos/${encodeURIComponent(target.id)}`, {
          method: 'DELETE',
          credentials: 'same-origin'
        });
        confirmed = response.ok;
      } catch {
        confirmed = false;
      }
      if (!confirmed) return;
      // The notice can outrun the task list: the visible-tab poll refreshes
      // notices only, so reload the board before switching — the task must
      // already be in Mis tareas when the view lands there, without a page
      // reload.
      try {
        await load();
      } catch {
        // A failed reload keeps the switch; the next poll brings the task.
      }
      state.notices = state.notices.filter((notice) => notice.id !== noticeId);
      state.notice = state.notices.find((notice) => !notice.leido) ?? state.notices[0] ?? null;
      state.view = 'my';
      state.selectedTaskId = target.taskId;
    },
    // S3/P1: coordination can move any task from the team board; an assignee
    // still only updates the tasks assigned to them. The server re-checks both.
    async updateStatus(id, status) {
      const task = teamTasks().find((item) => item.id === id);
      if (!task) return { ok: false, message: 'No se encontró la tarea en este equipo.' };
      if (task.ownerId !== state.me.id && state.team.role !== 'coordinador') {
        return { ok: false, message: 'Sólo podés actualizar las tareas que tenés asignadas.' };
      }
      const estado = ESTADO_POR_ETIQUETA[status];
      if (!estado) return { ok: false, message: 'Elegí un estado válido.' };
      const result = await writeTask(`${teamPath}/tareas/${encodeURIComponent(id)}`, 'PATCH', { estado }, 'No se pudo actualizar la tarea.');
      if (!result.ok) return result;
      const updated = toTask(result.payload.tarea, state.team.id);
      state.tasks = state.tasks.map((item) => (item.id === updated.id ? updated : item));
      return { ok: true, message: `Tarea «${task.title}» actualizada: ${status}.` };
    }
  };
}
