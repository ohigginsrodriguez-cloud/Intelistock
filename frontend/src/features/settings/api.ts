import { api, query } from '@/shared/api/client'
import type {
  AuditEvent, BusinessInfo, BusinessRole, CalendarException, EffectiveDay, Member, ScheduleDay, ScheduleStatus, ScheduleVersion,
} from '@/shared/api/types'

export const getBusiness = (businessId: number, signal?: AbortSignal) =>
  api<BusinessInfo>(`/negocios/${businessId}`, { signal })

export const renameBusiness = (businessId: number, nombre: string) =>
  api<BusinessInfo>(`/negocios/${businessId}`, { method: 'PATCH', body: { nombre } })

export const listMembers = (businessId: number, signal?: AbortSignal) =>
  api<Member[]>(`/negocios/${businessId}/usuarios`, { signal })

export const createMember = (businessId: number, data: { username: string; password: string; rol: BusinessRole }) =>
  api<Member>(`/negocios/${businessId}/usuarios`, { method: 'POST', body: data })

export const addExistingMember = (businessId: number, data: { username: string; rol: BusinessRole }) =>
  api(`/negocios/${businessId}/membresias`, { method: 'POST', body: data })

export const changeRole = (businessId: number, userId: number, rol: BusinessRole) =>
  api(`/negocios/${businessId}/usuarios/${userId}`, { method: 'PATCH', body: { rol } })

export const removeMember = (businessId: number, userId: number) =>
  api(`/negocios/${businessId}/usuarios/${userId}`, { method: 'DELETE' })

export const listAudit = (businessId: number, limit = 20, signal?: AbortSignal) =>
  api<AuditEvent[]>(`/negocios/${businessId}/auditoria${query({ limit, offset: 0 })}`, { signal })

export const getSchedule = (businessId: number, signal?: AbortSignal) =>
  api<ScheduleStatus>(`/negocios/${businessId}/horario-semanal`, { signal })

export const saveSchedule = (businessId: number, vigenteDesde: string, dias: ScheduleDay[]) =>
  api<ScheduleVersion>(`/negocios/${businessId}/horario-semanal`, {
    method: 'PUT', body: { vigente_desde: vigenteDesde, dias },
  })

export const getEffectiveCalendar = (businessId: number, desde: string, hasta: string, signal?: AbortSignal) =>
  api<EffectiveDay[]>(`/negocios/${businessId}/calendario-efectivo${query({ desde, hasta })}`, { signal })

export const listExceptions = (businessId: number, desde: string, hasta: string, signal?: AbortSignal) =>
  api<CalendarException[]>(`/negocios/${businessId}/calendario-operativo${query({ fecha_desde: desde, fecha_hasta: hasta })}`, { signal })

export const saveException = (businessId: number, data: CalendarException) =>
  api<CalendarException>(`/negocios/${businessId}/calendario-operativo/${data.fecha}`, {
    method: 'PUT',
    body: {
      fecha: data.fecha,
      estado: data.estado,
      ...(data.minutos_operativos ? { minutos_operativos: data.minutos_operativos } : {}),
    },
  })

export const deleteException = (businessId: number, fecha: string) =>
  api(`/negocios/${businessId}/calendario-operativo/${fecha}`, { method: 'DELETE' })

export const countRedundantExceptions = (businessId: number, signal?: AbortSignal) =>
  api<{ total: number }>(`/negocios/${businessId}/calendario-operativo/redundantes`, { signal })

export const simplifyExceptions = (businessId: number) =>
  api<{ eliminadas: number }>(`/negocios/${businessId}/calendario-operativo/simplificar`, { method: 'POST' })
