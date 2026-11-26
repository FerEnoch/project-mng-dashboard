# Feedback: acceso, filas clicables, coordinador total, invitación con token
Branch: `feat/team-task-board` · Sin commits (rige lo mismo: partir el diff ajeno al commitear).

## Specs (verbatim usuario)

- S1. “hay ring sobre el título "Elegí tu equipo", al acceder”
- S2. “El detalle de la tarea debe abrirse al tocar en la row, y no solo en el título de la tarea”
- S3. “El coordinador del proyecto debe poder cambiar el estado de las tareas y eliminarlas del backlog”
- S4. “Si voy a invitar a un nuevo integrante desde la UI siendo coordinador, debo poder enviar el formulario sin el campo obligatorio "responsable", porque justamente el responsable es el invitado, y hasta que no confirme, no aparece en la lista. Pon la funcionalidad de invitar al equipo dentro del selector de "responsable", con la opción "Invitar un nuevo integrante". Si se selecciona, sale modal para poner el nombre, email, rol, y escribir el correo de invitación (opcional, si no, va con placeholder). El link de invitación debería ir con token, ya que se estaría creando un usuario.”

## Proposals (parent, a validar por el usuario)

- P1. Estado por coordinador (S3): el servidor ya lo permite (actualizarTarea: coordinador todo); agregar control de estado en el detalle de vista equipo visible solo para coordinación, con el mismo guard visual que Nueva tarea/borrar. Sin cambios de autorización.
- P2. Invitación con token (S4): emitir token de invitación dedicado (hash en DB, expiración 7 días, un solo uso) en vez de reutilizar el magic-link de login de 15 min; URL `/acceso?invitacion=<token>` que pre-rellena email y, al confirmar el enlace de acceso, crea la membresía. Si exige migración (`pending_team_invites` ya existe: verificar columna), el worker la propone y la frena para aprobación en vez de crearla.
- P3. Fila clicable accesible (S2): handler en la row + mantener botón semántico; foco visible solo con teclado (`:focus-visible`), sin romper lectores de pantalla.
- P4. Visibilidad de pendiente (S4): el invitado figura como “pendiente de confirmación” en el selector/roster hasta canjear; la tarea puede crearse sin responsable y asignarse al confirmar (o quedar sin asignar, a decisión documentada del worker).

## Decisions (usuario, previas al worker)

- D1. Borrado: CUALQUIER ESTADO. El coordinador borra tareas en cualquier estado desde el backlog (se quita el gate de estado; se mantiene solo-coordinación + 404). Actualizar tests y copy.
- D2. Invitación: MENSAJE PERSONALIZADO. Campo opcional en el modal; si se deja vacío va el texto por defecto; el mensaje viaja en el email.
- D3. Token: LINK ACTUAL 15 MIN. Sin migración; el link de invitación es el magic-link de acceso vigente (un solo uso). Si el worker detecta que algo lo impide, lo reporta y frena en vez de crear esquema.

## Tasks

- T1 · S1-S4 + P1-P4 · done · parent inline · especificar + explorar superficies
- T2 · S1-S4 + P1-P4 · done · bounded writer `gentle-ai-worker` ×2 rondas (85/85 + D2) + parent inline (imports S7). Suite 86/86.
- T3 · S1-S4 + P1-P4 · done · verifier independiente: todo met, 0 bloqueos (advisories menores). Suite 86/86, diff-check limpio.

## Log

- L1. Feedback verbatim: “hay ring sobre el título "Elegí tu equipo", al acceder - El detalle de la tarea debe abrirse al tocar en la row, y no solo en el título de la tarea - El coordinador del proyecto debe poder cambiar el estado de las tareas y eliminarlas del backlog - Si voy a invitar a un nuevo integrante desde la UI siendo coordinador, debo poder enviar el formulario sin el campo obligatorio "responsable", porque justamente el responsable es el invitado, y hasta que no confirme, no aparece en la lista. Pon la funcionalidad de invitar al equipo dentro del selector de "responsable", con la opción "Invitar un nuevo integrante". Si se selecciona, sale modal para poner el nombre, email, rol, y escribir el correo de invitación (opcional, si no, va con placeholder). El link de invitación debería ir con token, ya que se estaría creando un usuario. Acepto sugerencias si me estoy olvidando de algo”
