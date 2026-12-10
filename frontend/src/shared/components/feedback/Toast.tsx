import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { CheckCircle2, OctagonAlert, X } from 'lucide-react'
import { ToastContext, type ToastApi } from '@/shared/context/toast'
import { IconButton } from '../ui/Button'

interface Toast {
  id: number
  tone: 'success' | 'danger'
  title: string
  body?: ReactNode
}

/**
 * Avisos breves de confirmación. Los errores que requieren corregir algo se
 * muestran en línea; los avisos solo complementan.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const nextId = useRef(1)

  const dismiss = useCallback((id: number) => {
    setToasts((current) => current.filter((toast) => toast.id !== id))
  }, [])

  const push = useCallback((toast: Omit<Toast, 'id'>) => {
    const id = nextId.current++
    setToasts((current) => [...current.slice(-2), { ...toast, id }])
    window.setTimeout(() => dismiss(id), toast.tone === 'danger' ? 9000 : 6000)
  }, [dismiss])

  const api = useMemo<ToastApi>(() => ({
    success: (title, body) => push({ tone: 'success', title, body }),
    error: (title, body) => push({ tone: 'danger', title, body }),
  }), [push])

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="toast-region" role="region" aria-label="Notificaciones" aria-live="polite">
        {toasts.map((toast) => (
          <div key={toast.id} className={`toast toast-${toast.tone}`} role={toast.tone === 'danger' ? 'alert' : 'status'}>
            {toast.tone === 'success' ? <CheckCircle2 aria-hidden="true" /> : <OctagonAlert aria-hidden="true" />}
            <div className="toast-body">
              <div className="toast-title">{toast.title}</div>
              {toast.body && <div className="text-sm text-secondary">{toast.body}</div>}
            </div>
            <IconButton label="Cerrar aviso" small onClick={() => dismiss(toast.id)}>
              <X aria-hidden="true" />
            </IconButton>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

