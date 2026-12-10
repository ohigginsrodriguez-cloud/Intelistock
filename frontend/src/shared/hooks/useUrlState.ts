import { useCallback } from 'react'
import { useSearchParams } from 'react-router'

/**
 * Filtros, orden y página en la URL para que sean compartibles y sobrevivan
 * a recargar o volver atrás. Cambiar un filtro reinicia la paginación.
 */
export function useUrlState<K extends string>(defaults: Record<K, string>) {
  const [params, setParams] = useSearchParams()
  const values = Object.fromEntries(
    Object.entries(defaults).map(([key, value]) => [key, params.get(key) ?? value]),
  ) as Record<K, string>
  const offset = Math.max(0, Number(params.get('offset')) || 0)

  const set = useCallback((changes: Partial<Record<K | 'offset', string | number | null>>) => {
    setParams((current) => {
      const next = new URLSearchParams(current)
      let resetOffset = false
      for (const [key, value] of Object.entries(changes)) {
        if (key !== 'offset') resetOffset = true
        const defaultValue = key === 'offset' ? '0' : (defaults as Record<string, string>)[key]
        if (value === null || value === undefined || value === '' || String(value) === defaultValue) next.delete(key)
        else next.set(key, String(value))
      }
      if (resetOffset && !('offset' in changes)) next.delete('offset')
      return next
    }, { replace: true })
  }, [setParams, defaults])

  return { values, offset, set }
}
