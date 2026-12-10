import { NavLink } from 'react-router'
import { useBusiness } from '@/shared/context/business'

export function ImportsNav() {
  const { basePath } = useBusiness()
  return (
    <nav className="subnav" aria-label="Secciones de importaciones">
      <NavLink to={`${basePath}/importaciones`} end>Historial</NavLink>
      <NavLink to={`${basePath}/importaciones/nueva`}>Nueva importación</NavLink>
      <NavLink to={`${basePath}/importaciones/calidad-datos`}>Calidad de datos</NavLink>
    </nav>
  )
}
