import { Suspense } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router'
import { Building2, ShieldCheck, SlidersHorizontal, UserRound } from 'lucide-react'
import { BrandMark } from '@/shared/components/layout/BrandMark'
import { LoadingState } from '@/shared/components/feedback/States'
import { RouteErrorBoundary } from '../pages/RouteErrorBoundary'
import { UserMenu } from './UserMenu'

/**
 * Cuenta personal: no depende de ningún negocio, así que sigue disponible con
 * negocios suspendidos, sin negocios o para la administración de plataforma.
 */
export function AccountLayout() {
  const location = useLocation()
  return (
    <div className="account-shell">
      <a className="skip-link" href="#contenido">Saltar al contenido</a>
      <header className="account-topbar">
        <Link to="/" className="sidebar-brand"><BrandMark /> IntelliStock</Link>
        <span className="grow" />
        <UserMenu environment="account" />
      </header>
      <div className="account-layout">
        <nav className="account-nav" aria-label="Secciones de la cuenta">
          <NavLink to="/cuenta" end><UserRound aria-hidden="true" />Perfil</NavLink>
          <NavLink to="/cuenta/seguridad"><ShieldCheck aria-hidden="true" />Seguridad</NavLink>
          <NavLink to="/cuenta/preferencias"><SlidersHorizontal aria-hidden="true" />Preferencias</NavLink>
          <NavLink to="/cuenta/negocios"><Building2 aria-hidden="true" />Mis negocios</NavLink>
        </nav>
        <main id="contenido" tabIndex={-1} className="stack-lg" style={{ minWidth: 0 }}>
          <RouteErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<LoadingState />}><Outlet /></Suspense>
          </RouteErrorBoundary>
        </main>
      </div>
    </div>
  )
}
