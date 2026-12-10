import { Link, Outlet } from 'react-router'
import { Activity, Building2, Cpu, LayoutDashboard, MailPlus, ScrollText } from 'lucide-react'
import { BrandMark } from '@/shared/components/layout/BrandMark'
import { Breadcrumbs, Shell, SidebarNav, type NavSection } from './ShellParts'
import { UserMenu } from './UserMenu'

const SECTIONS: NavSection[] = [
  {
    title: 'Plataforma',
    items: [
      { to: '/admin', label: 'Resumen', icon: <LayoutDashboard aria-hidden="true" />, end: true },
      { to: '/admin/negocios', label: 'Negocios', icon: <Building2 aria-hidden="true" /> },
      { to: '/admin/invitaciones', label: 'Invitaciones', icon: <MailPlus aria-hidden="true" /> },
    ],
  },
  {
    title: 'Sistema',
    items: [
      { to: '/admin/trabajos', label: 'Trabajos de predicción', icon: <Cpu aria-hidden="true" /> },
      { to: '/admin/auditoria', label: 'Auditoría', icon: <ScrollText aria-hidden="true" /> },
    ],
  },
]

/**
 * Consola de plataforma: shell propio, independiente de cualquier negocio.
 * Comparte tokens y componentes, no la navegación del negocio.
 */
export function PlatformLayout() {
  return (
    <Shell
      className="shell-console"
      sidebar={(
        <>
          <Link to="/admin" className="sidebar-brand">
            <BrandMark /> IntelliStock <span className="brand-tag">CONSOLA</span>
          </Link>
          <SidebarNav sections={SECTIONS} label="Navegación de la consola" />
          <div className="sidebar-footer">
            <span className="nav-section-title" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Activity aria-hidden="true" width={14} height={14} /> Administración de plataforma
            </span>
          </div>
        </>
      )}
      breadcrumbs={<Breadcrumbs root={{ label: 'Consola', to: '/admin' }} />}
      topbarActions={<UserMenu environment="platform" />}
    >
      <Outlet />
    </Shell>
  )
}
