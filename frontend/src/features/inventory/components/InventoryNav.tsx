import { NavLink } from 'react-router'
import { useBusiness } from '@/shared/context/business'

export function InventoryNav() {
  const { basePath } = useBusiness()
  return (
    <nav className="subnav" aria-label="Secciones de inventario">
      <NavLink to={`${basePath}/inventario`} end>Productos</NavLink>
      <NavLink to={`${basePath}/inventario/movimientos`}>Movimientos</NavLink>
    </nav>
  )
}
