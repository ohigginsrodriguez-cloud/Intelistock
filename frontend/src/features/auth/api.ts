import { ApiError, api, setCsrfToken } from '@/shared/api/client'
import type { Session, SessionsSummary } from '@/shared/api/types'

export const sessionKey = ['session'] as const

/** Sesión actual o `null` si no hay sesión; otros errores se propagan. */
export async function fetchSession(signal?: AbortSignal): Promise<Session | null> {
  try {
    const session = await api<Session>('/auth/session', { signal, anonymous: true })
    setCsrfToken(session.csrf_token)
    return session
  } catch (error) {
    if (error instanceof ApiError && error.kind === 'unauthenticated') {
      setCsrfToken(null)
      return null
    }
    throw error
  }
}

export async function login(username: string, password: string): Promise<Session> {
  const session = await api<Session>('/auth/login', {
    method: 'POST', body: { username, password }, anonymous: true,
  })
  setCsrfToken(session.csrf_token)
  return session
}

export async function logout(): Promise<void> {
  await api('/auth/logout', { method: 'POST' })
  setCsrfToken(null)
}

export interface InvitationInfo {
  valida: boolean
  nombre_negocio_sugerido: string | null
  expira_en: string
}

export const validateInvitation = (token: string, signal?: AbortSignal) =>
  api<InvitationInfo>(`/auth/invitaciones/${encodeURIComponent(token)}`, { signal, anonymous: true })

export async function activateInvitation(data: {
  token: string
  nombre_negocio: string
  username: string
  password: string
}): Promise<Session> {
  const session = await api<Session>('/auth/invitaciones/activar', { method: 'POST', body: data, anonymous: true })
  setCsrfToken(session.csrf_token)
  return session
}

export const changePassword = (data: {
  current_password: string
  new_password: string
  new_password_confirmation: string
}) => api<{ mensaje: string }>('/auth/change-password', { method: 'POST', body: data })

export const fetchSessionsSummary = (signal?: AbortSignal) =>
  api<SessionsSummary>('/auth/sesiones', { signal })

export const closeOtherSessions = () =>
  api<{ sesiones_cerradas: number }>('/auth/sesiones/cerrar-otras', { method: 'POST' })
