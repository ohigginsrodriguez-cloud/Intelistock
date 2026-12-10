import type { ReactNode } from 'react'
import {
  AlertTriangle, CheckCircle2, Info, Inbox, OctagonAlert, RefreshCw, WifiOff,
} from 'lucide-react'
import { ApiError } from '@/shared/api/client'
import { errorMessage } from '@/shared/lib/errors'
import { Button } from '../ui/Button'

type Tone = 'info' | 'success' | 'warning' | 'danger' | 'neutral'

const ICONS: Record<Tone, ReactNode> = {
  info: <Info aria-hidden="true" />,
  success: <CheckCircle2 aria-hidden="true" />,
  warning: <AlertTriangle aria-hidden="true" />,
  danger: <OctagonAlert aria-hidden="true" />,
  neutral: <Info aria-hidden="true" />,
}

export interface AlertProps {
  tone?: Tone
  title?: ReactNode
  children?: ReactNode
  actions?: ReactNode
  /** `alert` interrumpe al lector de pantalla; úsalo para errores. */
  live?: 'polite' | 'assertive' | false
  className?: string
}

export function Alert({ tone = 'info', title, children, actions, live = false, className }: AlertProps) {
  const role = live === 'assertive' ? 'alert' : live === 'polite' ? 'status' : undefined
  return (
    <div className={['alert', `alert-${tone}`, className].filter(Boolean).join(' ')} role={role}>
      {ICONS[tone]}
      <div className="alert-body">
        {title && <span className="alert-title">{title}</span>}
        {children && <div>{children}</div>}
        {actions && <div className="alert-actions">{actions}</div>}
      </div>
    </div>
  )
}

export function ErrorState({
  error, onRetry, title = 'No se pudo cargar la información',
}: { error: unknown; onRetry?: () => void; title?: string }) {
  const offline = error instanceof ApiError && (error.kind === 'network' || error.kind === 'timeout')
  return (
    <div className="state" role="alert">
      {offline ? <WifiOff aria-hidden="true" /> : <AlertTriangle aria-hidden="true" />}
      <h2>{title}</h2>
      <p>{errorMessage(error)}</p>
      {onRetry && (
        <div className="row">
          <Button icon={<RefreshCw aria-hidden="true" />} onClick={onRetry}>Reintentar</Button>
        </div>
      )}
    </div>
  )
}

export function EmptyState({
  title, children, action, icon,
}: { title: string; children?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="state">
      {icon ?? <Inbox aria-hidden="true" />}
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {action && <div className="row">{action}</div>}
    </div>
  )
}

export function LoadingState({ label = 'Cargando…' }: { label?: string }) {
  return (
    <div className="state" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <p>{label}</p>
    </div>
  )
}

export function SkeletonRows({ rows = 5, columns = 4 }: { rows?: number; columns?: number }) {
  return (
    <tbody aria-hidden="true">
      {Array.from({ length: rows }, (_, row) => (
        <tr key={row}>
          {Array.from({ length: columns }, (_, column) => (
            <td key={column}><span className="skeleton" style={{ width: `${50 + ((row + column) % 4) * 12}%` }} /></td>
          ))}
        </tr>
      ))}
    </tbody>
  )
}
