// API-backed data source for the board. It exposes the same surface as the
// fixture model in `board-state.mjs`, so the rendering code does not change.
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
const PRIORIDADES = { baja: 'Baja', media: 'Media', alta: 'Alta' };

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
    owner: row.responsable?.nombre ?? 'Sin asignar',
    initials: initialsOf(row.responsable?.nombre),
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
  if (!payload.ok || !Array.isArray(payload.equipos) || payload.equipos.length === 0) return null;
  return { id: payload.id ?? null, nombre: payload.nombre ?? '', equipos: payload.equipos };
}

export async function createApiBoard(width, { equipo, member }) {
  const desktop = width > BREAKPOINT;
  const state = {
    me: { id: member.id, name: member.name },
    team: { id: equipo.id, name: equipo.nombre },
    tasks: [],
    notices: [],
    notice: null,
    view: desktop ? 'team' : 'my',
    selectedTaskId: null
  };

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

  await load();

  return {
    isLive: true,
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
    openAssignment() {},
    async openNotice(noticeId) {
      const target = state.notices.find((notice) => notice.id === noticeId);
      if (!target) return;
      if (!target.leido) {
        let confirmed = false;
        try {
          const response = await fetch(`/api/avisos/${encodeURIComponent(target.id)}/leido`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({})
          });
          confirmed = response.ok;
        } catch {
          confirmed = false;
        }
        if (!confirmed) return;
        target.leido = true;
        state.notice = state.notices.find((notice) => !notice.leido) ?? state.notices[0] ?? null;
      }
      state.view = 'my';
      state.selectedTaskId = target.taskId;
    },
    async updateStatus(id, status) {
      const task = teamTasks().find((item) => item.id === id);
      if (!task) return { ok: false, message: 'No se encontró la tarea en este equipo.' };
      if (task.ownerId !== state.me.id) return { ok: false, message: 'Sólo podés actualizar las tareas que tenés asignadas.' };
      const estado = ESTADO_POR_ETIQUETA[status];
      if (!estado) return { ok: false, message: 'Elegí un estado válido.' };
      const response = await fetch(`/api/equipos/${encodeURIComponent(state.team.id)}/tareas/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ estado })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) return { ok: false, message: payload.error ?? 'No se pudo actualizar la tarea.' };
      const updated = toTask(payload.tarea, state.team.id);
      state.tasks = state.tasks.map((item) => (item.id === updated.id ? updated : item));
      return { ok: true, message: `Tarea ${id} actualizada: ${status}.` };
    }
  };
}
