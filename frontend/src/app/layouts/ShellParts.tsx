import { Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { Link, NavLink, useLocation, useMatches } from 'react-router'
import { Menu as MenuIcon, X } from 'lucide-react'
import { IconButton } from '@/shared/components/ui/Button'
import { LoadingState } from '@/shared/components/feedback/States'
import { RouteErrorBoundary } from '../pages/RouteErrorBoundary'

export interface NavItem {
  to: string
  label: string
  icon: ReactNode
  end?: boolean
}

export interface NavSection {
  title: string
  items: NavItem[]
}

export function SidebarNav({ sections, label }: { sections: NavSection[]; label: string }) {
  return (
    <nav className="nav" aria-label={label}>
      {sections.filter((section) => section.items.length > 0).map((section) => (
        <div className="nav-section" key={section.title}>
          <span className="nav-section-title">{section.title}</span>
          {section.items.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} className="nav-link">
              {item.icon}
              <span>{item.label}</span>
            </NavLink>
          ))}
        </div>
      ))}
    </nav>
  )
}

export interface CrumbHandle {
  crumb?: string
}

/** Migas de pan a partir de `handle.crumb` de cada ruta coincidente. */
export function Breadcrumbs({ root }: { root: { label: string; to: string } }) {
  const matches = useMatches()
  const crumbs = matches
    .map((match) => ({ label: (match.handle as CrumbHandle | undefined)?.crumb, to: match.pathname }))
    .filter((crumb): crumb is { label: string; to: string } => Boolean(crumb.label))
  const items = [root, ...crumbs.filter((crumb) => crumb.to.replace(/\/$/, '') !== root.to.replace(/\/$/, ''))]
  return (
    <nav aria-label="Ruta de navegación">
      <ol className="breadcrumbs">
        {items.map((crumb, index) => (
          <li key={`${crumb.to}-${index}`}>
            {index < items.length - 1 ? <Link to={crumb.to}>{crumb.label}</Link> : <span aria-current="page">{crumb.label}</span>}
          </li>
        ))}
      </ol>
    </nav>
  )
}

/**
 * Estructura común: barra lateral (panel en móvil), barra superior y
 * contenido con su propia frontera de errores y carga diferida.
 */
export function Shell({
  sidebar, topbarActions, breadcrumbs, banner, className, children,
}: {
  sidebar: ReactNode
  topbarActions: ReactNode
  breadcrumbs: ReactNode
  banner?: ReactNode
  className?: string
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const location = useLocation()
  const toggleRef = useRef<HTMLButtonElement>(null)
  const sidebarRef = useRef<HTMLElement>(null)
  const [lastPath, setLastPath] = useState(location.pathname)

  if (location.pathname !== lastPath) {
    setLastPath(location.pathname)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return undefined
    sidebarRef.current?.querySelector<HTMLElement>('a, button')?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false)
        toggleRef.current?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  return (
    <div className={['shell', className].filter(Boolean).join(' ')}>
      <a className="skip-link" href="#contenido">Saltar al contenido</a>
      {open && <div className="sidebar-overlay" aria-hidden="true" onClick={() => setOpen(false)} />}
      <aside ref={sidebarRef} id="barra-lateral" className={`sidebar${open ? ' is-open' : ''}`} aria-label="Navegación">
        {open && (
          <IconButton label="Cerrar menú" className="mobile-nav-button" style={{ alignSelf: 'flex-end', color: 'inherit' }}
            onClick={() => { setOpen(false); toggleRef.current?.focus() }}>
            <X aria-hidden="true" />
          </IconButton>
        )}
        {sidebar}
      </aside>
      <div className="main">
        <header className="topbar">
          <IconButton
            ref={toggleRef}
            label="Abrir menú"
            className="mobile-nav-button"
            aria-controls="barra-lateral"
            aria-expanded={open}
            onClick={() => setOpen(true)}
          >
            <MenuIcon aria-hidden="true" />
          </IconButton>
          <div className="topbar-title">{breadcrumbs}</div>
          <div className="topbar-actions">{topbarActions}</div>
        </header>
        {banner}
        <main id="contenido" tabIndex={-1}>
          <RouteErrorBoundary resetKey={location.pathname}>
            <Suspense fallback={<LoadingState />}>{children}</Suspense>
          </RouteErrorBoundary>
        </main>
      </div>
    </div>
  )
}
