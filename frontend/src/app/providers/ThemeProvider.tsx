import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ThemeContext, type ThemePreference } from '@/shared/context/theme'

const STORAGE_KEY = 'intelistock-theme'

function readPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return stored === 'light' || stored === 'dark' ? stored : 'system'
  } catch {
    return 'system'
  }
}

function applyTheme(preference: ThemePreference): void {
  const root = document.documentElement
  if (preference === 'system') root.removeAttribute('data-theme')
  else root.setAttribute('data-theme', preference)
}

/** Aplica el tema guardado antes del primer render (sin script en línea: CSP). */
export function initTheme(): void {
  applyTheme(readPreference())
}

/** Preferencia personal del dispositivo; no es una configuración del negocio. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setState] = useState<ThemePreference>(readPreference)

  useEffect(() => {
    applyTheme(preference)
  }, [preference])

  const setPreference = useCallback((value: ThemePreference) => {
    setState(value)
    try {
      if (value === 'system') localStorage.removeItem(STORAGE_KEY)
      else localStorage.setItem(STORAGE_KEY, value)
    } catch {
      // Sin almacenamiento disponible el tema dura solo esta visita.
    }
  }, [])

  const value = useMemo(() => ({ preference, setPreference }), [preference, setPreference])
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
