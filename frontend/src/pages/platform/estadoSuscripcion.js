export function estadoSuscripcion(negocio) {
  if (negocio.estado_suscripcion === 'suspendido') return 'Suspendido'
  if (!negocio.acceso_habilitado) return 'Vencido'
  return 'Activo'
}
