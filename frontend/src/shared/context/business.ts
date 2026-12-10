import { createContext, useContext } from 'react'
import type { SessionBusiness } from '@/shared/api/types'

export interface BusinessContextValue {
  business: SessionBusiness
  businessId: number
  isAdmin: boolean
  /** Prefijo de rutas del negocio activo, p. ej. `/app/3`. */
  basePath: string
}

export const BusinessContext = createContext<BusinessContextValue | null>(null)

/**
 * Negocio activo validado contra la sesión. La URL nunca concede acceso: el
 * backend vuelve a verificar la membresía en cada solicitud.
 */
export function useBusiness(): BusinessContextValue {
  const context = useContext(BusinessContext)
  if (!context) throw new Error('useBusiness requiere BusinessLayout')
  return context
}

const LAST_BUSINESS_KEY = 'intelistock-last-business'

export function rememberBusiness(businessId: number): void {
  try {
    localStorage.setItem(LAST_BUSINESS_KEY, String(businessId))
  } catch {
    // Preferencia opcional.
  }
}

export function lastBusiness(): number | null {
  try {
    const value = Number(localStorage.getItem(LAST_BUSINESS_KEY))
    return Number.isInteger(value) && value > 0 ? value : null
  } catch {
    return null
  }
}
