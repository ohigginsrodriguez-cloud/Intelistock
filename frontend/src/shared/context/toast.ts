import { createContext, useContext, type ReactNode } from 'react'

export interface ToastApi {
  success: (title: string, body?: ReactNode) => void
  error: (title: string, body?: ReactNode) => void
}

export const ToastContext = createContext<ToastApi | null>(null)

export function useToast(): ToastApi {
  const context = useContext(ToastContext)
  if (!context) throw new Error('useToast requiere ToastProvider')
  return context
}
