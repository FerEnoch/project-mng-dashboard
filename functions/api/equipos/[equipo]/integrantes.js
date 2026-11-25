// GET, POST, PATCH, DELETE /api/equipos/:equipo/integrantes
export {
  listarIntegrantes as onRequestGet,
  invitarIntegrante as onRequestPost,
  cambiarRolIntegrante as onRequestPatch,
  quitarIntegrante as onRequestDelete
} from '../../../_shared/equipos.mjs';
