import type { AccessState, ExpiryProximity, InvitationState, JobState } from '@/shared/api/types'
import type { BadgeTone } from '@/shared/components/ui/Display'

export const ACCESS: Record<AccessState, { label: string; tone: BadgeTone }> = {
  activo: { label: 'Activo', tone: 'success' },
  suspendido: { label: 'Suspendido', tone: 'danger' },
  vencido: { label: 'Vencido', tone: 'warning' },
}

export const PROXIMITY: Record<ExpiryProximity, { label: string; tone: BadgeTone }> = {
  sin_vencimiento: { label: 'Sin vencimiento', tone: 'neutral' },
  normal: { label: 'Vigente', tone: 'neutral' },
  por_vencer: { label: 'Por vencer', tone: 'warning' },
  vencida: { label: 'Vencida', tone: 'danger' },
}

export const INVITATION: Record<InvitationState, { label: string; tone: BadgeTone }> = {
  pendiente: { label: 'Pendiente', tone: 'info' },
  usada: { label: 'Usada', tone: 'success' },
  expirada: { label: 'Expirada', tone: 'neutral' },
  revocada: { label: 'Revocada', tone: 'danger' },
}

export const JOB: Record<JobState, { label: string; tone: BadgeTone }> = {
  pendiente: { label: 'En espera', tone: 'info' },
  ejecutando: { label: 'En curso', tone: 'primary' },
  completado: { label: 'Completado', tone: 'success' },
  fallido: { label: 'Fallido', tone: 'danger' },
}

export const PLATFORM_ACTIONS: Record<string, string> = {
  actualizar_suscripcion: 'Cambio de suscripción',
  crear_invitacion_registro: 'Invitación creada',
  revocar_invitacion_registro: 'Invitación revocada',
  activar_invitacion_registro: 'Invitación usada (negocio creado)',
  provisionar_negocio: 'Negocio aprovisionado desde el servidor',
  conceder_admin_plataforma: 'Acceso de plataforma concedido',
  revocar_admin_plataforma: 'Acceso de plataforma revocado',
  consultar_negocio_plataforma: 'Consulta del detalle de un negocio',
  restablecer_password_administrativo: 'Contraseña restablecida desde el servidor',
  confirmar_admin_plataforma: 'Acceso de plataforma revisado',
  migracion_admin_plataforma: 'Acceso de plataforma asignado por actualización',
  migracion_admin_plataforma_excluido: 'Acceso de plataforma no asignado por actualización',
  agregar_membresia: 'Integrante agregado',
  retirar_membresia: 'Integrante retirado',
  cambiar_rol: 'Perfil cambiado',
  crear_usuario: 'Cuenta creada',
}
