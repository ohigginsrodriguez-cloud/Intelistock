import { Navigate, isRouteErrorResponse, useRouteError, useSearchParams } from 'react-router'
import { Compass, Lock } from 'lucide-react'
import { useAuth } from '@/shared/context/auth'
import { lastBusiness } from '@/shared/context/business'
import { ButtonLink } from '@/shared/components/ui/Button'
import { LoadingState } from '@/shared/components/feedback/States'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'

export function NotFoundPage({
  title = 'No encontramos esta página',
  description = 'Puede que el enlace sea incorrecto o que ya no tengas acceso.',
}: { title?: string; description?: string }) {
  useDocumentTitle('Página no encontrada')
  return (
    <div className="page page-narrow">
      <div className="card">
        <div className="state">
          <Compass aria-hidden="true" />
          <h1 style={{ fontSize: 'var(--text-xl)' }}>{title}</h1>
          <p>{description}</p>
          <div className="row"><ButtonLink to="/" variant="primary">Ir al inicio</ButtonLink></div>
        </div>
      </div>
    </div>
  )
}

export function ForbiddenPage({ description = 'Tu perfil no permite usar esta sección. Si la necesitas, pide acceso a un administrador.' }: { description?: string }) {
  useDocumentTitle('Sin permiso')
  return (
    <div className="page page-narrow">
      <div className="card">
        <div className="state">
          <Lock aria-hidden="true" />
          <h1 style={{ fontSize: 'var(--text-xl)' }}>No tienes permiso para ver esta sección</h1>
          <p>{description}</p>
          <div className="row"><ButtonLink to="/" variant="primary">Ir al inicio</ButtonLink></div>
        </div>
      </div>
    </div>
  )
}

/** Error al resolver una ruta (frontera de React Router). */
export function RouterErrorPage() {
  const error = useRouteError()
  if (isRouteErrorResponse(error) && error.status === 404) {
    return <div className="full-screen-state"><NotFoundPage /></div>
  }
  return (
    <div className="full-screen-state">
      <div className="card" style={{ maxWidth: 480 }}>
        <div className="state" role="alert">
          <h1 style={{ fontSize: 'var(--text-xl)' }}>Algo salió mal</h1>
          <p>Recarga la página para continuar. Tu información está a salvo.</p>
          <div className="row">
            <button type="button" className="btn btn-primary" onClick={() => window.location.assign('/')}>Volver al inicio</button>
          </div>
        </div>
      </div>
    </div>
  )
}

/** Decide el entorno inicial según la sesión. */
export function HomeRedirect() {
  const { session, status } = useAuth()
  const [params] = useSearchParams()
  if (status === 'loading') return <LoadingState label="Cargando tu sesión…" />
  // Enlaces de invitación anteriores apuntaban a «/?invite=…».
  const invite = params.get('invite')
  if (invite && !session) return <Navigate to={`/activar?invite=${encodeURIComponent(invite)}`} replace />
  if (!session) return <Navigate to="/login" replace />
  const remembered = lastBusiness()
  const business = session.negocios.find((negocio) => negocio.negocio_id === remembered) ?? session.negocios[0]
  if (business) return <Navigate to={`/app/${business.negocio_id}`} replace />
  if (session.es_admin_plataforma) return <Navigate to="/admin" replace />
  return <Navigate to="/cuenta/negocios" replace />
}
