import { useEffect, useMemo } from 'react'
import { Link, Outlet, useLocation, useNavigate, useParams } from 'react-router'
import {
  Boxes, Check, ChevronsUpDown, FileUp, Home, Settings, Shield, ShoppingCart, TrendingUp,
} from 'lucide-react'
import { useSession } from '@/shared/context/auth'
import { BusinessContext, rememberBusiness, type BusinessContextValue } from '@/shared/context/business'
import type { SessionBusiness } from '@/shared/api/types'
import { BrandMark } from '@/shared/components/layout/BrandMark'
import { Menu } from '@/shared/components/ui/Menu'
import { ButtonLink } from '@/shared/components/ui/Button'
import { todayISO } from '@/shared/lib/format'
import { NotFoundPage } from '../pages/StatusPages'
import { Breadcrumbs, Shell, SidebarNav, type NavSection } from './ShellParts'
import { UserMenu } from './UserMenu'

export const ROLE_LABELS: Record<SessionBusiness['rol'], string> = {
  administrador: 'Administrador',
  usuario: 'Operador',
}

export function accessBlocked(business: SessionBusiness, today = todayISO()): boolean {
  if (business.estado_suscripcion === 'suspendido') return true
  return Boolean(business.suscripcion_vence_el && business.suscripcion_vence_el < today)
}

function BusinessSwitcher({ current, businesses }: { current: SessionBusiness; businesses: SessionBusiness[] }) {
  const navigate = useNavigate()
  const location = useLocation()
  const content = (
    <>
      <span className="business-avatar" aria-hidden="true">{current.nombre.slice(0, 1).toUpperCase()}</span>
      <span className="business-switch-text">
        <span className="business-switch-name">{current.nombre}</span>
        <span className="business-switch-role">{ROLE_LABELS[current.rol]}</span>
      </span>
    </>
  )
  if (businesses.length < 2) {
    return <div className="business-switch" aria-label={`Negocio: ${current.nombre}`}>{content}</div>
  }
  // Conserva la sección actual (ventas, inventario…) al cambiar de negocio.
  const section = location.pathname.split('/')[3]
  return (
    <Menu
      label="Cambiar de negocio"
      align="left"
      heading="Tus negocios"
      items={businesses.map((business) => ({
        key: String(business.negocio_id),
        label: (
          <span className="row-between grow">
            <span>{business.nombre}</span>
            {business.negocio_id === current.negocio_id && <Check aria-label="Negocio actual" />}
          </span>
        ),
        onSelect: () => navigate(`/app/${business.negocio_id}${section ? `/${section}` : ''}`),
      }))}
      trigger={({ ref, ...props }) => (
        <button ref={ref} type="button" className="business-switch" aria-label={`Negocio actual: ${current.nombre}. Cambiar de negocio`} {...props}>
          {content}
          <ChevronsUpDown aria-hidden="true" />
        </button>
      )}
    />
  )
}

function BlockedBusiness({ business }: { business: SessionBusiness }) {
  const suspended = business.estado_suscripcion === 'suspendido'
  return (
    <div className="page page-narrow">
      <div className="card">
        <div className="state" role="alert">
          <Shield aria-hidden="true" />
          <h1 style={{ fontSize: 'var(--text-xl)' }}>
            {suspended ? 'El acceso a este negocio está suspendido' : 'La suscripción de este negocio venció'}
          </h1>
          <p>
            Tus datos se conservan. Para reactivar el acceso, comunícate con la administración de IntelliStock.
            Mientras tanto puedes usar tu cuenta personal.
          </p>
          <div className="row"><ButtonLink to="/cuenta" variant="primary">Ir a mi cuenta</ButtonLink></div>
        </div>
      </div>
    </div>
  )
}

/** Entorno de negocio: navegación por tareas y contexto del negocio activo. */
export function BusinessLayout() {
  const session = useSession()
  const params = useParams()
  const businessId = Number(params.businessId)
  const business = session.negocios.find((item) => item.negocio_id === businessId)

  useEffect(() => {
    if (business) rememberBusiness(business.negocio_id)
  }, [business])

  const context = useMemo<BusinessContextValue | null>(() => business ? {
    business,
    businessId: business.negocio_id,
    isAdmin: business.rol === 'administrador',
    basePath: `/app/${business.negocio_id}`,
  } : null, [business])

  if (!business || !context) {
    return (
      <div className="full-screen-state">
        <NotFoundPage title="No tienes acceso a este negocio" description="Verifica el enlace o elige uno de tus negocios." />
      </div>
    )
  }

  const blocked = accessBlocked(business)
  const base = context.basePath
  const sections: NavSection[] = blocked ? [] : [
    {
      title: 'Operación',
      items: [
        { to: base, label: 'Inicio', icon: <Home aria-hidden="true" />, end: true },
        { to: `${base}/ventas`, label: 'Ventas', icon: <ShoppingCart aria-hidden="true" /> },
        { to: `${base}/inventario`, label: 'Inventario', icon: <Boxes aria-hidden="true" /> },
      ],
    },
    {
      title: 'Inteligencia',
      items: [{ to: `${base}/predicciones`, label: 'Predicciones', icon: <TrendingUp aria-hidden="true" /> }],
    },
    {
      title: 'Gestión',
      items: context.isAdmin ? [
        { to: `${base}/importaciones`, label: 'Importaciones', icon: <FileUp aria-hidden="true" /> },
        { to: `${base}/configuracion`, label: 'Configuración', icon: <Settings aria-hidden="true" /> },
      ] : [],
    },
  ]

  return (
    <BusinessContext.Provider value={context}>
      <Shell
        sidebar={(
          <>
            <Link to={base} className="sidebar-brand"><BrandMark /> IntelliStock</Link>
            <BusinessSwitcher current={business} businesses={session.negocios} />
            <SidebarNav sections={sections} label="Navegación del negocio" />
            {session.es_admin_plataforma && (
              <div className="sidebar-footer">
                <Link to="/admin" className="nav-link"><Shield aria-hidden="true" /><span>Consola de plataforma</span></Link>
              </div>
            )}
          </>
        )}
        breadcrumbs={<Breadcrumbs root={{ label: business.nombre, to: base }} />}
        topbarActions={<UserMenu environment="business" />}
      >
        {blocked ? <BlockedBusiness business={business} /> : <Outlet key={business.negocio_id} />}
      </Shell>
    </BusinessContext.Provider>
  )
}
