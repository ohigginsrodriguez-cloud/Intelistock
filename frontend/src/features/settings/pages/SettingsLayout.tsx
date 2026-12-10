import { NavLink, Outlet } from 'react-router'
import { useBusiness } from '@/shared/context/business'
import { PageHeader } from '@/shared/components/ui/Display'

export default function SettingsLayout() {
  const { basePath } = useBusiness()
  return (
    <div className="page">
      <PageHeader title="Configuración" description="Datos del negocio, equipo y horario. Tus ajustes personales están en tu cuenta." />
      <nav className="subnav" aria-label="Secciones de configuración">
        <NavLink to={`${basePath}/configuracion/general`}>General</NavLink>
        <NavLink to={`${basePath}/configuracion/equipo`}>Equipo y permisos</NavLink>
        <NavLink to={`${basePath}/configuracion/horario`}>Horario y calendario</NavLink>
      </nav>
      <Outlet />
    </div>
  )
}
