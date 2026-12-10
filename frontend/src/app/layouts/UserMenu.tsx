import { useNavigate } from 'react-router'
import { Building2, LogOut, Shield, ShieldCheck, SlidersHorizontal, UserRound } from 'lucide-react'
import { useAuth, useSession } from '@/shared/context/auth'
import { lastBusiness } from '@/shared/context/business'
import { Menu, type MenuItem } from '@/shared/components/ui/Menu'
import { useToast } from '@/shared/context/toast'

export function initials(username: string): string {
  return username.replace(/[^a-zA-Z0-9]/g, '').slice(0, 2).toUpperCase() || '?'
}

/** Menú de perfil: cuenta personal, cambio de entorno y salida. */
export function UserMenu({ environment }: { environment: 'business' | 'platform' | 'account' }) {
  const session = useSession()
  const { signOut } = useAuth()
  const navigate = useNavigate()
  const toast = useToast()
  const username = session.usuario.username
  const hasBusinesses = session.negocios.length > 0

  const items: MenuItem[] = [
    { key: 'perfil', label: 'Mi perfil', icon: <UserRound aria-hidden="true" />, to: '/cuenta' },
    { key: 'seguridad', label: 'Seguridad', icon: <ShieldCheck aria-hidden="true" />, to: '/cuenta/seguridad' },
    { key: 'preferencias', label: 'Preferencias', icon: <SlidersHorizontal aria-hidden="true" />, to: '/cuenta/preferencias' },
  ]
  if (environment !== 'business' && hasBusinesses) {
    const id = session.negocios.some((negocio) => negocio.negocio_id === lastBusiness())
      ? lastBusiness()
      : session.negocios[0]?.negocio_id
    items.push({
      key: 'negocio', label: 'Ir a mi negocio', icon: <Building2 aria-hidden="true" />,
      to: `/app/${id}`, separatorBefore: true,
    })
  }
  if (environment !== 'platform' && session.es_admin_plataforma) {
    items.push({
      key: 'consola', label: 'Consola de plataforma', icon: <Shield aria-hidden="true" />,
      to: '/admin', separatorBefore: environment === 'business' || !hasBusinesses,
    })
  }
  items.push({
    key: 'salir',
    label: 'Cerrar sesión',
    icon: <LogOut aria-hidden="true" />,
    separatorBefore: true,
    onSelect: () => {
      signOut()
        .catch(() => toast.error('No se pudo confirmar el cierre de sesión', 'Se borró la información de este dispositivo.'))
        .finally(() => navigate('/login', { replace: true }))
    },
  })

  return (
    <Menu
      label="Menú de la cuenta"
      heading={<span>Sesión iniciada como <strong>{username}</strong></span>}
      items={items}
      trigger={({ ref, ...props }) => (
        <button ref={ref} type="button" className="avatar-button" aria-label={`Cuenta de ${username}`} {...props}>
          <span className="avatar" aria-hidden="true">{initials(username)}</span>
          <span className="avatar-name">{username}</span>
        </button>
      )}
    />
  )
}
