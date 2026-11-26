# Coordinación: backlog, edición con aviso, estados con color, avisos e invitación en nueva tarea
Branch: `feat/team-task-board` · Delivery: `portada-tablero` sigue sin commit; esta unidad tampoco commitea.

## Specs

- S1. “El cooridnador puede eliminar del backlog (tablero de equipo) las tareas realizadas (marcadas como hecha)”
- S2. “Al crear una tarea, el coordinador tiene también la posibilidad de editarla (ícono de lapiz svg), y con la edición, se manda un correo al asignado informando la edición.”
- S3. “Elimina el cuadro "visible para vos - solo lectura - para cambiar el estado ..." y reemplazalo por un "ver en mis tareas" que lleve al detalle de la tarea en la screen "mis tareas".”
- S4. “Elimina el box con el texto superfluo "Esta tarea está a tu cargo - podés actualizar su estado.."”
- S5. “Aplica un código de color sutil para los diferentes estados de las tareas”
- S6. “Cambia el copy de "Datos reales de tu equipo..." por "Solo los integrantes de tu equipo pueden ver las tareas asignadas"”
- S7. “El screen de avisos tiene que mostrar las nuevas tareas asignadas, y deben eliminarse cuando el usuario las ve (solo sirve a modo de notificación de "no vista").”
- S8. “Propuesta: invitar personas al proyecto (link de invitación) directamente en el formulario de "nueva tarea", que hace el coordinador. Cuando el nuevo usuario ingresa con el link de invitación, ya está logeado en el proyecto”

## Tasks

- T1 · S1-S8 · done · parent inline · especificar + explorar superficies
- T2 · S1-S8 · done · bounded writer `gentle-ai-worker` (68/68, base 53) + parent inline cerró S7: nueva ruta functions/api/avisos/[aviso]/index.js (onRequestDelete) y matchRoute en tools/dev-server.mjs para DELETE tareas + DELETE avisos; HTTP real: ambos DELETE → 401 sin sesión (ruteo OK), /tablero → 200. Servidor de prueba apagado; próximo e2e lo levanta el usuario.
- T3 · S1-S8 · done · verifier 2ª ronda + correcciones (imports S7, botón S1, materialEdit S2). Suite 74/74, diff-check limpio.

## Log

- L1. Feedback verbatim del usuario: “El cooridnador puede eliminar del backlog (tablero de equipo) las tareas realizadas (marcadas como hecha) - Al crear una tarea, el coordinador tiene también la posibilidad de editarla (ícono de lapiz svg), y con la edición, se manda un correo al asignado informando la edición. - Elimina el cuadro "visible para vos - solo lectura - para cambiar el estado ..." y reemplazalo por un "ver en mis tareas" que lleve al detalle de la tarea en la screen "mis tareas". - Elimina el box con el texto superfluo "Esta tarea está a tu cargo - podés actualizar su estado.." - Aplica un código de color sutil para los diferentes estados de las tareas - CAmbia el copy de "Datos reales de tu equipo..." por "Solo los integrantes de tu equipo pueden ver las tareas asignadas" - El screen de avisos tiene que mostrar las nuevas tareas asignadas, y deben eliminarse cuando el usuario las ve (solo sirve a modo de notificación de "no vista"). - Propuesta: invitar personas al proyecto (link de invitación) directamente en el formulario de "nueva tarea", que hace el coordinador. Cuando el nuevo usuario ingresa con el link de invitación, ya está logeado en el proyecto. Que el worker haga los cambios”
