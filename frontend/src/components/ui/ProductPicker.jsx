import { useId, useMemo, useRef, useState } from 'react'

const normalizar = (texto) => String(texto ?? '')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .trim()

const etiquetaProducto = (product) => product?.nombre || ''

export default function ProductPicker({
  products = [],
  value = '',
  onChange,
  disabledIds = [],
  ariaLabel = 'Producto',
  placeholder = 'Escribe para buscar por nombre o SKU',
  required = false,
  maxResults = 50,
}) {
  const listId = useId()
  const containerRef = useRef(null)
  const selected = products.find(
    (product) => String(product.producto_id) === String(value),
  )
  const [draft, setDraft] = useState('')
  const [editing, setEditing] = useState(false)
  const [open, setOpen] = useState(false)
  const [highlighted, setHighlighted] = useState(0)
  const query = editing ? draft : etiquetaProducto(selected)

  const deshabilitados = useMemo(
    () => new Set(disabledIds.map(String)),
    [disabledIds],
  )

  const resultados = useMemo(() => {
    const etiquetaSeleccionada = etiquetaProducto(selected)
    const termino = normalizar(query === etiquetaSeleccionada ? '' : query)
    return products
      .filter((product) => {
        const esSeleccionado = String(product.producto_id) === String(value)
        if (!esSeleccionado && deshabilitados.has(String(product.producto_id))) return false
        if (!termino) return true
        const sku = `prod-${product.producto_id}`
        return (
          normalizar(product.nombre).includes(termino) ||
          normalizar(sku).includes(termino) ||
          normalizar(product.producto_id) === termino
        )
      })
      .slice(0, maxResults)
  }, [products, query, value, selected, deshabilitados, maxResults])

  const abrir = () => {
    if (!editing) setDraft(etiquetaProducto(selected))
    setEditing(true)
    setOpen(true)
    setHighlighted(0)
  }

  const seleccionar = (product) => {
    onChange?.(String(product.producto_id))
    setEditing(false)
    setDraft('')
    setOpen(false)
  }

  const cerrarYRestaurar = () => {
    setEditing(false)
    setDraft('')
    setOpen(false)
  }

  const manejarTeclado = (event) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (!open) {
        abrir()
        return
      }
      if (resultados.length) {
        setHighlighted((indice) => (indice + 1) % resultados.length)
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (!open) {
        abrir()
        return
      }
      if (resultados.length) {
        setHighlighted((indice) => (indice - 1 + resultados.length) % resultados.length)
      }
    } else if (event.key === 'Enter') {
      if (open && resultados[highlighted]) {
        event.preventDefault()
        seleccionar(resultados[highlighted])
      }
    } else if (event.key === 'Escape') {
      if (open) {
        event.preventDefault()
        cerrarYRestaurar()
      }
    }
  }

  const manejarBlur = (event) => {
    if (containerRef.current?.contains(event.relatedTarget)) return
    cerrarYRestaurar()
  }

  const mostrarLista = open && resultados.length > 0
  const sinResultados = open && resultados.length === 0

  return (
    <div
      className="product-picker"
      ref={containerRef}
      onBlur={manejarBlur}
    >
      <input
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={mostrarLista ? `${listId}-${highlighted}` : undefined}
        autoComplete="off"
        placeholder={placeholder}
        value={query}
        required={required && !selected}
        onFocus={abrir}
        onClick={abrir}
        onChange={(event) => {
          setDraft(event.target.value)
          setEditing(true)
          setOpen(true)
          setHighlighted(0)
          if (selected) onChange?.('')
        }}
        onKeyDown={manejarTeclado}
      />
      {mostrarLista && (
        <div className="product-picker-list" role="listbox" id={listId}>
          {resultados.map((product, index) => (
            <button
              key={product.producto_id}
              id={`${listId}-${index}`}
              type="button"
              role="option"
              aria-selected={index === highlighted}
              className={`product-picker-option${index === highlighted ? ' is-highlighted' : ''}`}
              onMouseEnter={() => setHighlighted(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => seleccionar(product)}
            >
              <span>{product.nombre}</span>
              <small>
                PROD-{product.producto_id}
                {product.stock_actual != null ? ` · ${product.stock_actual} disponibles` : ''}
              </small>
            </button>
          ))}
        </div>
      )}
      {sinResultados && (
        <div className="product-picker-empty" role="status">
          No hay productos que coincidan con “{query}”.
        </div>
      )}
    </div>
  )
}
