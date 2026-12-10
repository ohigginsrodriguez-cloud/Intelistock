import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { businessKeys } from '@/shared/api/keys'
import type { Product } from '@/shared/api/types'
import { formatMoney } from '@/shared/lib/money'
import { formatQuantity } from '@/shared/lib/format'
import { searchProducts } from '../api'
import { resolveEnter } from '../model/productSearch'

export interface ProductPickerProps {
  businessId: number
  onSelect: (product: Product) => void
  label?: string
  /** Permite elegir productos sin existencias (captura histórica). */
  allowOutOfStock?: boolean
  /** Incluye productos dados de baja (captura histórica). */
  includeInactive?: boolean
  autoFocus?: boolean
  disabled?: boolean
  id?: string
}

const DEBOUNCE_MS = 200

/**
 * Busca productos en el servidor por nombre o SKU (no carga todo el
 * catálogo). Con el teclado: flechas para moverse, Enter para agregar,
 * Escape para cerrar. Enter nunca usa resultados de una búsqueda anterior:
 * si la búsqueda del texto actual no ha llegado, espera a que llegue.
 */
export function ProductPicker({
  businessId, onSelect, label = 'Buscar producto', allowOutOfStock = false, includeInactive = false,
  autoFocus, disabled = false, id,
}: ProductPickerProps) {
  const listId = useId()
  const statusId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [term, setTerm] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)
  const [navigated, setNavigated] = useState(false)
  /** Enter presionado antes de que llegaran los resultados de este texto. */
  const [queuedEnter, setQueuedEnter] = useState<string | null>(null)
  const queryClient = useQueryClient()
  /** Texto vigente, leído al llegar una búsqueda asíncrona (se actualiza solo en eventos). */
  const latestText = useRef('')
  const searchKey = (value: string) => [...businessKeys.products(businessId), 'busqueda', value, includeInactive]
  const [message, setMessage] = useState<string | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(text.trim()), DEBOUNCE_MS)
    return () => window.clearTimeout(timer)
  }, [text])

  const results = useQuery({
    queryKey: searchKey(term),
    queryFn: ({ signal }) => searchProducts(businessId, term, signal, includeInactive),
    enabled: open && !disabled,
    staleTime: 10_000,
    placeholderData: (previous) => previous,
  })
  const items = results.data?.items ?? []
  /** Los resultados mostrados corresponden exactamente a lo escrito. */
  const fresh = results.isSuccess && !results.isPlaceholderData && term === text.trim()
  const searching = !fresh && !results.isError && text.trim() !== ''
  const selectable = (product: Product) => allowOutOfStock || product.stock_actual > 0

  const reset = () => {
    latestText.current = ''
    setText('')
    setTerm('')
    setActive(0)
    setNavigated(false)
    setQueuedEnter(null)
  }

  const choose = (product: Product) => {
    if (!selectable(product)) {
      setMessage(`«${product.nombre}» no tiene existencias disponibles.`)
      return
    }
    setMessage(null)
    onSelect(product)
    reset()
    inputRef.current?.focus()
  }

  const resolve = (typed: string, found: Product[]) => {
    const outcome = resolveEnter(typed, found, active, navigated)
    if (!outcome) return
    if ('product' in outcome) choose(outcome.product)
    else { setMessage(outcome.message); setOpen(true) }
  }

  /** Enter antes de que lleguen los resultados de este texto: busca ya y resuelve al llegar. */
  const resolveWhenReady = (typed: string) => {
    setTerm(typed)
    setQueuedEnter(typed)
    setMessage(null)
    queryClient.fetchQuery({
      queryKey: searchKey(typed),
      queryFn: ({ signal }) => searchProducts(businessId, typed, signal, includeInactive),
      staleTime: 10_000,
    }).then((page) => {
      // Si mientras tanto se escribió otra cosa, esta respuesta ya no aplica.
      if (latestText.current.trim() === typed) resolve(typed, page.items)
    }).catch(() => {
      if (latestText.current.trim() === typed) setMessage('No se pudo buscar productos. Revisa tu conexión.')
    }).finally(() => {
      setQueuedEnter((current) => (current === typed ? null : current))
    })
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (!fresh) return
      setOpen(true)
      setNavigated(true)
      setActive((value) => Math.min(items.length - 1, value + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (!fresh) return
      setNavigated(true)
      setActive((value) => Math.max(0, value - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const typed = text.trim()
      if (!typed) return
      if (fresh) resolve(typed, items)
      else resolveWhenReady(typed)
    } else if (event.key === 'Escape') {
      setOpen(false)
    }
  }

  const showList = open && !disabled && text.trim() !== '' && (fresh || items.length > 0)
  const shown = fresh ? items : []
  const activeId = showList && navigated && shown[active] ? `${listId}-${shown[active].producto_id}` : undefined
  const status = disabled ? null
    : message ?? (searching && (queuedEnter !== null || showList) ? 'Buscando productos…' : null)

  return (
    <div className="combobox">
      <div className="input-group">
        <Search aria-hidden="true" />
        <input
          ref={inputRef}
          id={id}
          className="input"
          role="combobox"
          aria-label={label}
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={activeId}
          aria-describedby={status ? statusId : undefined}
          aria-busy={searching || undefined}
          autoComplete="off"
          autoFocus={autoFocus}
          disabled={disabled}
          placeholder="Nombre o SKU del producto"
          value={text}
          onChange={(event) => {
            latestText.current = event.target.value
            setText(event.target.value)
            setQueuedEnter(null)
            setOpen(true)
            setActive(0)
            setNavigated(false)
            setMessage(null)
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onKeyDown={onKeyDown}
        />
      </div>
      {showList && (
        <ul className="combobox-list" id={listId} role="listbox" aria-label="Productos encontrados" aria-busy={!fresh || undefined}>
          {!fresh && <li className="combobox-empty" role="option" aria-selected={false} aria-disabled>Buscando «{text.trim()}»…</li>}
          {fresh && shown.length === 0 && (
            <li className="combobox-empty" role="option" aria-selected={false} aria-disabled>No hay productos que coincidan con «{term}».</li>
          )}
          {shown.map((product, index) => {
            const unavailable = !selectable(product)
            return (
              <li
                key={product.producto_id}
                id={`${listId}-${product.producto_id}`}
                role="option"
                aria-selected={navigated && index === active}
                aria-disabled={unavailable || undefined}
                className="combobox-option"
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => { setActive(index); setNavigated(true) }}
                onClick={() => choose(product)}
              >
                <div className="combobox-option-main">
                  <div className="combobox-option-name">{product.nombre}</div>
                  <div className="combobox-option-meta">
                    {product.sku ? `SKU ${product.sku} · ` : ''}
                    {!product.activo ? 'Dado de baja · ' : ''}
                    {product.stock_actual > 0 ? `${formatQuantity(product.stock_actual)} disponibles` : 'Sin existencias'}
                  </div>
                </div>
                <span className="combobox-option-price">{formatMoney(product.precio_unitario)}</span>
              </li>
            )
          })}
        </ul>
      )}
      <p id={statusId} className="text-xs text-muted" role="status" aria-live="polite">{status ?? ''}</p>
      {results.isError && <p className="field-error" role="alert">No se pudo buscar productos. Revisa tu conexión.</p>}
    </div>
  )
}
