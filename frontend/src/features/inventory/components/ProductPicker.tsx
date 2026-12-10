import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Search } from 'lucide-react'
import { businessKeys } from '@/shared/api/keys'
import type { Product } from '@/shared/api/types'
import { formatMoney } from '@/shared/lib/money'
import { formatQuantity } from '@/shared/lib/format'
import { searchProducts } from '../api'

export interface ProductPickerProps {
  businessId: number
  onSelect: (product: Product) => void
  label?: string
  /** Permite elegir productos sin existencias (captura histórica). */
  allowOutOfStock?: boolean
  /** Incluye productos dados de baja (captura histórica). */
  includeInactive?: boolean
  autoFocus?: boolean
  id?: string
}

/**
 * Busca productos en el servidor por nombre o SKU (no carga todo el
 * catálogo). Con el teclado: flechas para moverse, Enter para agregar,
 * Escape para cerrar. Si el texto coincide exactamente con un SKU, Enter
 * agrega ese producto: así un lector que escriba el código y Enter funciona
 * sin cambiar el flujo.
 */
export function ProductPicker({
  businessId, onSelect, label = 'Buscar producto', allowOutOfStock = false, includeInactive = false, autoFocus, id,
}: ProductPickerProps) {
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [text, setText] = useState('')
  const [term, setTerm] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(0)

  useEffect(() => {
    const timer = window.setTimeout(() => setTerm(text.trim()), 200)
    return () => window.clearTimeout(timer)
  }, [text])

  const results = useQuery({
    queryKey: [...businessKeys.products(businessId), 'busqueda', term, includeInactive],
    queryFn: ({ signal }) => searchProducts(businessId, term, signal, includeInactive),
    enabled: open,
    staleTime: 10_000,
    placeholderData: (previous) => previous,
  })
  const items = results.data?.items ?? []
  const selectable = (product: Product) => allowOutOfStock || product.stock_actual > 0

  const choose = (product: Product | undefined) => {
    if (!product || !selectable(product)) return
    onSelect(product)
    setText('')
    setTerm('')
    setActive(0)
    inputRef.current?.focus()
  }

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setOpen(true)
      setActive((value) => Math.min(items.length - 1, value + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((value) => Math.max(0, value - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault()
      const typed = text.trim().toUpperCase()
      const bySku = typed ? items.find((product) => product.sku === typed) : undefined
      choose(bySku ?? items[active])
    } else if (event.key === 'Escape') {
      setOpen(false)
    }
  }

  const showList = open && (items.length > 0 || (!results.isFetching && term !== ''))
  const activeId = showList && items[active] ? `${listId}-${items[active].producto_id}` : undefined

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
          autoComplete="off"
          autoFocus={autoFocus}
          placeholder="Nombre o SKU del producto"
          value={text}
          onChange={(event) => { setText(event.target.value); setOpen(true); setActive(0) }}
          onFocus={() => setOpen(true)}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onKeyDown={onKeyDown}
        />
      </div>
      {showList && (
        <ul className="combobox-list" id={listId} role="listbox" aria-label="Productos encontrados">
          {items.length === 0 && <li className="combobox-empty" role="option" aria-selected={false} aria-disabled>No hay productos que coincidan con «{term}».</li>}
          {items.map((product, index) => {
            const disabled = !selectable(product)
            return (
              <li
                key={product.producto_id}
                id={`${listId}-${product.producto_id}`}
                role="option"
                aria-selected={index === active}
                aria-disabled={disabled || undefined}
                className="combobox-option"
                onMouseDown={(event) => event.preventDefault()}
                onMouseEnter={() => setActive(index)}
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
      {results.isError && <p className="field-error" role="alert">No se pudo buscar productos. Revisa tu conexión.</p>}
    </div>
  )
}
