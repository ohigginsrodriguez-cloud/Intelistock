import { api, apiPage, query } from '@/shared/api/client'
import type {
  AuditEvent, Invitation, InvitationState, JobState, PlatformBusiness, PlatformBusinessDetail, PlatformJob, PlatformSummary,
} from '@/shared/api/types'

export const fetchSummary = (signal?: AbortSignal) => api<PlatformSummary>('/plataforma/resumen', { signal })

export const listBusinesses = (filters: { q?: string; estado?: string }, offset: number, limit: number, signal?: AbortSignal) =>
  apiPage<PlatformBusiness>(`/plataforma/negocios${query({ ...filters, offset, limit })}`, { signal })

export const getBusiness = (id: number, signal?: AbortSignal) =>
  api<PlatformBusinessDetail>(`/plataforma/negocios/${id}`, { signal })

export const updateSubscription = (id: number, data: { estado_suscripcion?: 'activo' | 'suspendido'; suscripcion_vence_el?: string | null }) =>
  api<PlatformBusiness>(`/plataforma/negocios/${id}/suscripcion`, { method: 'PATCH', body: data })

export const listInvitations = (estado: InvitationState | '', offset: number, limit: number, signal?: AbortSignal) =>
  apiPage<Invitation>(`/plataforma/invitaciones${query({ estado, offset, limit })}`, { signal })

export const createInvitation = (data: { nombre_negocio_sugerido?: string; horas_vigencia: number }) =>
  api<{ invitacion_id: number; token: string; expira_en: string }>('/plataforma/invitaciones', { method: 'POST', body: data })

export const revokeInvitation = (id: number) =>
  api(`/plataforma/invitaciones/${id}/revocar`, { method: 'POST' })

export const listJobs = (estado: JobState | '', offset: number, limit: number, signal?: AbortSignal) =>
  apiPage<PlatformJob>(`/plataforma/trabajos${query({ estado, offset, limit })}`, { signal })

export const listAudit = (accion: string, offset: number, limit: number, signal?: AbortSignal) =>
  apiPage<AuditEvent>(`/plataforma/auditoria${query({ accion, offset, limit })}`, { signal })
