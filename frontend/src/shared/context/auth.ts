import { createContext, useContext } from 'react'
import type { Session } from '@/shared/api/types'

export interface AuthContextValue {
  session: Session | null
  status: 'loading' | 'error' | 'ready'
  error: unknown
  retry: () => void
  /** Guarda la sesión recibida al iniciar sesión o activar una invitación. */
  signIn: (session: Session) => void
  signOut: () => Promise<void>
  refresh: () => Promise<unknown>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth requiere AuthProvider')
  return context
}

/** Sesión garantizada dentro de rutas protegidas. */
export function useSession(): Session {
  const { session } = useAuth()
  if (!session) throw new Error('useSession requiere una sesión activa')
  return session
}
