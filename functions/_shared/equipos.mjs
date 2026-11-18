// Team endpoints. Every read is scoped to the signed-in member's membership
// rows, so a member of another team is indistinguishable from a missing team.

import { json, readSession, listTeams, findTeam } from './access.mjs';

export async function listarEquipos({ request, env }) {
  const session = await readSession(request, env);
  if (!session) return json({ ok: false, error: 'Sesión inválida o vencida.' }, 401);
  const teams = await listTeams(env, session);
  return json({
    ok: true,
    id: session.user_id,
    nombre: session.display_name,
    equipos: teams.map((team) => ({ id: team.id, nombre: team.name, rol: team.role }))
  });
}

export async function verEquipo({ request, env, params }) {
  const session = await readSession(request, env);
  if (!session) return json({ ok: false, error: 'Sesión inválida o vencida.' }, 401);
  const team = await findTeam(env, session, params.equipo);
  if (!team) return json({ ok: false, error: 'Equipo no encontrado.' }, 404);
  return json({ ok: true, equipo: { id: team.id, nombre: team.name, rol: team.role } });
}
