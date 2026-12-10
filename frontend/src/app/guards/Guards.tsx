import type { ReactNode } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from '@/shared/context/auth'
import { useBusiness } from '@/shared/context/business'
import { ErrorState, LoadingState } from '@/shared/components/feedback/States'
import { ForbiddenPage } from '../pages/StatusPages'

/** Exige sesión. La autorización real la decide el backend en cada solicitud. */
export function RequireAuth({ children }: { children?: ReactNode }) {
  const { session, status, error, retry } = useAuth()
  const location = useLocation()
  if (status === 'loading') {
    return <div className="full-screen-state"><LoadingState label="Cargando tu sesión…" /></div>
  }
  if (status === 'error') {
    return <div className="full-screen-state"><ErrorState error={error} onRetry={retry} title="No se pudo verificar tu sesión" /></div>
  }
  if (!session) {
    const from = `${location.pathname}${location.search}`
    return <Navigate to="/login" replace state={{ from }} />
  }
  return children ?? <Outlet />
}

/** Solo para cuentas sin sesión (inicio de sesión, activación). */
export function RequireAnonymous({ children }: { children?: ReactNode }) {
  const { session, status } = useAuth()
  if (status === 'loading') {
    return <div className="full-screen-state"><LoadingState label="Cargando…" /></div>
  }
  if (session) return <Navigate to="/" replace />
  return children ?? <Outlet />
}

export function RequirePlatformAdmin({ children }: { children?: ReactNode }) {
  const { session } = useAuth()
  if (!session?.es_admin_plataforma) {
    return <ForbiddenPage description="La consola de plataforma es exclusiva de la administración de IntelliStock." />
  }
  return children ?? <Outlet />
}

/** Secciones de gestión del negocio: solo administradores. */
export function RequireBusinessAdmin({ children }: { children?: ReactNode }) {
  const { isAdmin } = useBusiness()
  if (!isAdmin) return <ForbiddenPage />
  return children ?? <Outlet />
}
