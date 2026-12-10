import { useEffect, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Search, X } from 'lucide-react'
import { formatQuantity } from '@/shared/lib/format'
import { Button, IconButton } from './Button'

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info' | 'primary'

export function Badge({ tone = 'neutral', icon, children }: { tone?: BadgeTone; icon?: ReactNode; children: ReactNode }) {
  return <span className={`badge${tone === 'neutral' ? '' : ` badge-${tone}`}`}>{icon}{children}</span>
}

export function PageHeader({
  title, description, actions, children,
}: { title: ReactNode; description?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-header">
      <div className="page-header-text">
        <h1>{title}</h1>
        {description && <p>{description}</p>}
        {children}
      </div>
      {actions && <div className="page-header-actions">{actions}</div>}
    </header>
  )
}

export function MetricCard({
  label, value, hint, loading,
}: { label: string; value: ReactNode; hint?: ReactNode; loading?: boolean }) {
  return (
    <div className="metric">
      <div className="metric-label">{label}</div>
      <div className="metric-value">{loading ? <span className="skeleton" style={{ width: '60%', height: 28 }} /> : value}</div>
      {hint && <div className="metric-hint">{hint}</div>}
    </div>
  )
}

export function Pagination({
  offset, limit, total, onChange, label = 'Paginación', busy,
}: {
  offset: number
  limit: number
  total: number
  onChange: (offset: number) => void
  label?: string
  busy?: boolean
}) {
  if (total <= 0) return null
  const from = Math.min(total, offset + 1)
  const to = Math.min(total, offset + limit)
  return (
    <nav className="pagination" aria-label={label}>
      <span aria-live="polite">{formatQuantity(from)}–{formatQuantity(to)} de {formatQuantity(total)}</span>
      <div className="row">
        <Button size="sm" icon={<ChevronLeft aria-hidden="true" />} disabled={offset === 0 || busy}
          onClick={() => onChange(Math.max(0, offset - limit))}>
          Anterior
        </Button>
        <Button size="sm" disabled={to >= total || busy} onClick={() => onChange(offset + limit)}>
          Siguiente <ChevronRight aria-hidden="true" />
        </Button>
      </div>
    </nav>
  )
}

/** Búsqueda con retardo; el valor confirmado se comunica tras 300 ms. */
export function SearchInput({
  value, onChange, label, placeholder, id,
}: { value: string; onChange: (value: string) => void; label: string; placeholder?: string; id?: string }) {
  const [draft, setDraft] = useState(value)
  const [lastValue, setLastValue] = useState(value)
  if (value !== lastValue) {
    setLastValue(value)
    setDraft(value)
  }
  useEffect(() => {
    if (draft === value) return undefined
    const timer = window.setTimeout(() => onChange(draft.trim()), 300)
    return () => window.clearTimeout(timer)
  }, [draft, value, onChange])
  return (
    <div className="input-group">
      <Search aria-hidden="true" />
      <input
        id={id}
        className="input"
        type="search"
        aria-label={label}
        placeholder={placeholder}
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
      />
      {draft && (
        <IconButton label="Limpiar búsqueda" small className="input-action" onClick={() => { setDraft(''); onChange('') }}>
          <X aria-hidden="true" />
        </IconButton>
      )}
    </div>
  )
}
