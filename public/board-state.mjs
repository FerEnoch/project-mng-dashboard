// Fixture repository: replace this data source with an API in a later work unit.
// These client-side guards are UX rules, not authorization.
export const BREAKPOINT = 850;
export const navigation = Object.freeze({ my: 'Mis tareas', team: 'Tablero del equipo', inbox: 'Avisos' });
export const statuses = Object.freeze(['Por hacer', 'En curso', 'En revisión', 'Hecha', 'Cancelada']);
const me = { id: 'valentina', name: 'Valentina Ruiz', initials: 'VR' };
const team = { id: 'operaciones', name: 'Operaciones de clientes' };
const fixtures = [
  { id: 'OPS-041', title: 'Finalizar la guía de bienvenida', ownerId: 'valentina', owner: 'Valentina Ruiz', initials: 'VR', status: 'En curso', priority: 'Alta', due: '2026-10-14', description: 'Revisar los pasos de la primera semana y compartir la guía terminada con Julián para su revisión.' },
  { id: 'OPS-042', title: 'Confirmar el presupuesto de imprenta', ownerId: 'valentina', owner: 'Valentina Ruiz', initials: 'VR', status: 'Por hacer', priority: 'Media', due: '2026-10-15', description: 'Comparar el presupuesto actualizado con la cantidad acordada de 250 kits de bienvenida.' },
  { id: 'OPS-043', title: 'Revisar los textos del kit de bienvenida', ownerId: 'paula', owner: 'Paula Suárez', initials: 'PS', status: 'En revisión', priority: 'Alta', due: '2026-10-14', description: 'Revisar el tono y los datos de contacto del kit de bienvenida. Señalar los últimos ajustes antes de imprimir.' },
  { id: 'OPS-044', title: 'Revisar el formulario de nuevos clientes', ownerId: 'santiago', owner: 'Santiago Ríos', initials: 'SR', status: 'En curso', priority: 'Media', due: '2026-10-16', description: 'Comprobar que los campos obligatorios y el mensaje de confirmación sean claros para quienes llegan por primera vez.' },
  { id: 'OPS-045', title: 'Publicar las notas de traspaso a soporte', ownerId: 'julian', owner: 'Julián Costa', initials: 'JC', status: 'Hecha', priority: 'Baja', due: '2026-10-13', description: 'Dejar disponibles para todo el equipo las responsabilidades de soporte acordadas.' },
  { id: 'OPS-046', title: 'Confirmar la lista de control de entregas', ownerId: 'paula', owner: 'Paula Suárez', initials: 'PS', status: 'Por hacer', priority: 'Media', due: '2026-10-19', description: 'Confirmar los controles finales de calidad y quién revisa cada etapa de la entrega.' },
  { id: 'OPS-047', title: 'Preparar la encuesta de seguimiento', ownerId: 'paula', owner: 'Paula Suárez', initials: 'PS', status: 'En curso', priority: 'Baja', due: '2026-10-21', description: 'Redactar cinco preguntas para evaluar la primera semana de incorporación.' },
  { id: 'OPS-048', title: 'Probar el formulario de altas en el celular', ownerId: 'santiago', owner: 'Santiago Ríos', initials: 'SR', status: 'En revisión', priority: 'Alta', due: '2026-10-22', description: 'Comprobar que se puedan completar y enviar todos los campos desde una pantalla chica.' },
  { id: 'OPS-049', title: 'Actualizar la lista de contactos de soporte', ownerId: 'julian', owner: 'Julián Costa', initials: 'JC', status: 'Por hacer', priority: 'Media', due: '2026-10-23', description: 'Confirmar los canales y horarios que van a figurar en el kit.' }
].map(task => ({ ...task, teamId: team.id }));

export function formatDate(date) {
  return new Intl.DateTimeFormat('es-AR', {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC'
  }).format(new Date(`${date}T12:00:00Z`));
}

export function createBoard(width) {
  const desktop = width > BREAKPOINT;
  const hasMine = fixtures.some(task => task.ownerId === me.id);
  const initialView = (desktop || !hasMine) ? 'team' : 'my';
  const state = {
    me: { ...me }, team: { ...team }, tasks: structuredClone(fixtures),
    notice: { taskId: 'OPS-042', assignedBy: 'Julián Costa', date: '2026-10-14' },
    view: initialView, selectedTaskId: (initialView === 'team' && desktop) ? 'OPS-043' : null
  };
  const teamTasks = () => state.tasks.filter(task => task.teamId === state.team.id);
  const visible = () => teamTasks().filter(task => state.view === 'team' || (state.view === 'my' && task.ownerId === state.me.id));
  return {
    snapshot: () => structuredClone(state),
    visibleTasks: () => structuredClone(visible()),
    selectedTask: () => structuredClone(visible().find(task => task.id === state.selectedTaskId) ?? null),
    navigate(view) {
      if (!Object.hasOwn(navigation, view)) return false;
      state.view = view;
      state.selectedTaskId = desktop ? (visible().find(task => task.ownerId !== state.me.id) ?? visible()[0])?.id ?? null : null;
      return true;
    },
    selectTask(id) {
      if (id !== null && !visible().some(task => task.id === id)) return false;
      state.selectedTaskId = id;
      return true;
    },
    // "Ver en mis tareas": opens the task's detail in My tasks. The guard is
    // against the target view, so a task that is not yours never gets forced
    // into My tasks, and no state changes when the answer is no.
    openMyTask(id) {
      if (!teamTasks().some(task => task.id === id && task.ownerId === state.me.id)) return false;
      state.view = 'my';
      state.selectedTaskId = id;
      return true;
    },
    openAssignment() {
      state.view = 'my';
      state.selectedTaskId = state.notice.taskId;
    },
    updateStatus(id, status) {
      const task = teamTasks().find(task => task.id === id);
      if (!task) return { ok: false, message: 'No se encontró la tarea en este equipo.' };
      if (task.ownerId !== state.me.id) return { ok: false, message: 'Solo podés actualizar las tareas que tenés asignadas.' };
      if (!statuses.includes(status)) return { ok: false, message: 'Elegí un estado válido.' };
      task.status = status;
      return { ok: true, message: `Estado actualizado en esta demo: ${task.title} · ${status}.` };
    }
  };
}
