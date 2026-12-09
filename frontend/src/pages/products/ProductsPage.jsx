import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ajustarInventario, crearProducto, darBajaProducto, editarProducto,
  listarMovimientosProducto, listarProductos, obtenerMensajeError, registrarEntrada,
} from '../../routes/api'
import Modal from '../../components/ui/Modal'
import { descargarCsv, imprimirReporte } from '../../utils/exportReport'

const emptyForm = { nombre: '', precio_unitario: '', stock_actual: '' }
const emptyInventoryForm = { cantidad: '', motivo: '' }

export default function ProductsPage({ negocioId }) {
  const [products, setProducts] = useState([])
  const [catalogNegocioId, setCatalogNegocioId] = useState(null)
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [inventoryBusy, setInventoryBusy] = useState(false)
  const [inventoryOperation, setInventoryOperation] = useState(null)
  const [inventoryForm, setInventoryForm] = useState(emptyInventoryForm)
  const [error, setError] = useState('')
  const [inventoryError, setInventoryError] = useState('')
  const [bajaError, setBajaError] = useState('')
  const [menuProductId, setMenuProductId] = useState(null)
  const [message, setMessage] = useState('')
  const [bajaProduct, setBajaProduct] = useState(null)
  const [bajaMotivo, setBajaMotivo] = useState('')
  const [bajaBusy, setBajaBusy] = useState(false)
  const bajaKey = useRef(null)
  const [kardexProduct, setKardexProduct] = useState(null)
  const [kardexMovimientos, setKardexMovimientos] = useState([])
  const [kardexLoading, setKardexLoading] = useState(false)
  const [kardexError, setKardexError] = useState('')
  const inventoryKey = useRef(null)
  const inventoryInputRef = useRef(null)
  const inventoryTriggerRef = useRef(null)
  const restoreInventoryFocus = useRef(false)
  const negocioIdRef = useRef(negocioId)
  const previousNegocioId = useRef(negocioId)

  const refresh = useCallback(async () => {
    const requestedNegocioId = negocioId
    try {
      const nextProducts = await listarProductos(requestedNegocioId)
      if (negocioIdRef.current !== requestedNegocioId) return
      setProducts(nextProducts)
      setCatalogNegocioId(requestedNegocioId)
      setError('')
    } catch (err) {
      if (negocioIdRef.current !== requestedNegocioId) return
      setProducts([])
      setCatalogNegocioId(requestedNegocioId)
      setError(obtenerMensajeError(err, 'No se pudo cargar el catálogo de productos.'))
    } finally {
      if (negocioIdRef.current === requestedNegocioId) setLoading(false)
    }
  }, [negocioId])

  useEffect(() => {
    negocioIdRef.current = negocioId
    if (previousNegocioId.current === negocioId) return
    previousNegocioId.current = negocioId
    inventoryKey.current = null
    inventoryTriggerRef.current = null
    restoreInventoryFocus.current = false
    setInventoryOperation(null)
    setInventoryForm(emptyInventoryForm)
    setEditingId(null)
    setForm(emptyForm)
    setProducts([])
    setCatalogNegocioId(null)
    setError('')
    setMessage('')
    setLoading(true)
  }, [negocioId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga asíncrona inicial del catálogo
    refresh()
  }, [refresh])

  useEffect(() => {
    if (inventoryOperation) {
      inventoryInputRef.current?.focus()
      return
    }
    if (restoreInventoryFocus.current) {
      restoreInventoryFocus.current = false
      if (inventoryTriggerRef.current?.isConnected) inventoryTriggerRef.current.focus()
    }
  }, [inventoryOperation])

  useEffect(() => {
    if (menuProductId === null) return undefined
    const cerrar = () => setMenuProductId(null)
    const alPresionarTecla = (event) => { if (event.key === 'Escape') setMenuProductId(null) }
    document.addEventListener('click', cerrar)
    document.addEventListener('keydown', alPresionarTecla)
    return () => {
      document.removeEventListener('click', cerrar)
      document.removeEventListener('keydown', alPresionarTecla)
    }
  }, [menuProductId])

  const cancelEdit = () => {
    setEditingId(null)
    setForm(emptyForm)
  }

  const openKardex = async (product) => {
    setKardexProduct(product)
    setKardexLoading(true)
    setKardexError('')
    try {
      const movs = await listarMovimientosProducto(product.producto_id)
      setKardexMovimientos(Array.isArray(movs) ? movs : [])
    } catch (err) {
      setKardexError(obtenerMensajeError(err, 'No se pudieron cargar los movimientos.'))
    } finally {
      setKardexLoading(false)
    }
  }

  const openBaja = (product) => {
    setBajaProduct(product)
    setBajaMotivo('')
    setBajaError('')
    bajaKey.current = crypto.randomUUID()
  }

  const edit = (product) => {
    setEditingId(product.producto_id)
    setForm({
      nombre: product.nombre,
      precio_unitario: String(product.precio_unitario),
      stock_actual: '',
    })
    setMessage('')
    setError('')
  }

  const submit = async (event) => {
    event.preventDefault()
    const requestedNegocioId = negocioId
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (editingId) {
        await editarProducto(requestedNegocioId, editingId, {
          nombre: form.nombre,
          precio_unitario: Number(form.precio_unitario),
        })
      } else {
        await crearProducto(requestedNegocioId, {
          nombre: form.nombre,
          precio_unitario: Number(form.precio_unitario),
          stock_actual: Number(form.stock_actual || 0),
        })
      }
      if (negocioIdRef.current !== requestedNegocioId) return
      setMessage(editingId ? 'Producto actualizado.' : 'Producto registrado.')
      cancelEdit()
      await refresh()
    } catch (err) {
      if (negocioIdRef.current !== requestedNegocioId) return
      setError(obtenerMensajeError(err))
    } finally {
      setBusy(false)
    }
  }

  const openInventoryOperation = (type, product, trigger) => {
    inventoryKey.current = null
    inventoryTriggerRef.current = trigger
    restoreInventoryFocus.current = false
    setInventoryOperation({ type, product, negocioId })
    setInventoryForm(emptyInventoryForm)
    setMessage('')
    setInventoryError('')
  }

  const closeInventoryOperation = ({ restoreFocus = true } = {}) => {
    inventoryKey.current = null
    restoreInventoryFocus.current = restoreFocus
    setInventoryOperation(null)
    setInventoryForm(emptyInventoryForm)
    setInventoryError('')
  }

  const changeInventoryField = (field, value) => {
    inventoryKey.current = null
    setInventoryForm((current) => ({ ...current, [field]: value }))
  }

  const submitInventory = async (event) => {
    event.preventDefault()
    if (inventoryOperation.negocioId !== negocioIdRef.current) return
    const motivo = inventoryForm.motivo.trim()
    const value = Number(inventoryForm.cantidad)
    if (!motivo) {
      setInventoryError('El motivo es obligatorio.')
      return
    }
    if (!Number.isInteger(value) || value < (inventoryOperation.type === 'entrada' ? 1 : 0)) {
      setInventoryError(inventoryOperation.type === 'entrada'
        ? 'La cantidad debe ser un número entero mayor que cero.'
        : 'El saldo objetivo debe ser un número entero igual o mayor que cero.')
      return
    }
    if (
      inventoryOperation.type === 'ajuste'
      && value < inventoryOperation.product.stock_actual
      && !window.confirm(`El saldo de ${inventoryOperation.product.nombre} bajará de ${inventoryOperation.product.stock_actual} a ${value}. ¿Confirmar ajuste?`)
    ) {
      inventoryKey.current = null
      return
    }

    inventoryKey.current ||= crypto.randomUUID()
    setInventoryBusy(true)
    setInventoryError('')
    setMessage('')
    try {
      let successMessage
      if (inventoryOperation.type === 'entrada') {
        await registrarEntrada(inventoryOperation.product.producto_id, value, motivo, inventoryKey.current)
        successMessage = `Entrada de ${value} unidades registrada para ${inventoryOperation.product.nombre}.`
      } else {
        await ajustarInventario(inventoryOperation.product.producto_id, value, motivo, inventoryKey.current)
        successMessage = `Saldo de ${inventoryOperation.product.nombre} ajustado a ${value} unidades.`
      }
      if (inventoryOperation.negocioId !== negocioIdRef.current) return
      setMessage(successMessage)
      closeInventoryOperation()
      await refresh()
    } catch (err) {
      if (inventoryOperation.negocioId !== negocioIdRef.current) return
      setInventoryError(obtenerMensajeError(err))
    } finally {
      setInventoryBusy(false)
    }
  }

  const catalogBelongsToCurrentBusiness = catalogNegocioId === negocioId
  const visibleProducts = catalogBelongsToCurrentBusiness ? products : []
  const activeEditingId = catalogBelongsToCurrentBusiness ? editingId : null
  const visibleForm = catalogBelongsToCurrentBusiness ? form : emptyForm
  const activeInventoryOperation = inventoryOperation?.negocioId === negocioId ? inventoryOperation : null

  return (
    <div className="page-content workspace-page">
      <section className="workspace-hero">
        <div>
          <p className="eyebrow">CATÁLOGO DEL NEGOCIO</p>
          <h1>Productos</h1>
          <p className="subtitle">Registra los artículos que después estarán disponibles al capturar ventas.</p>
        </div>
        <span className="status-chip info"><i /><span>{visibleProducts.length} productos</span></span>
      </section>

      {error && <p className="notice notice-danger" role="alert">{error}</p>}
      {message && <p className="notice notice-success" role="status">{message}</p>}

      <div className="product-admin-grid">
        <form className="panel product-form" onSubmit={submit}>
          <div>
            <p className="panel-kicker">{activeEditingId ? 'EDICIÓN' : 'NUEVO PRODUCTO'}</p>
            <h2>{activeEditingId ? 'Editar producto' : 'Registrar producto'}</h2>
            <p className="panel-description">
              {activeEditingId
                ? 'El saldo se modifica únicamente con las acciones de inventario del catálogo.'
                : 'Si capturas un stock inicial, quedará registrado automáticamente como la primera entrada de Movimientos.'}
            </p>
          </div>
          <label className="form-field">Nombre
            <input value={visibleForm.nombre} required maxLength={150} autoComplete="off"
              disabled={!catalogBelongsToCurrentBusiness}
              onChange={(event) => setForm((current) => ({ ...current, nombre: event.target.value }))}
              placeholder="Ej. Café molido 250 g" />
          </label>
          <label className="form-field">Precio unitario
            <input type="number" min="0" step="0.01" value={visibleForm.precio_unitario} required
              disabled={!catalogBelongsToCurrentBusiness}
              onChange={(event) => setForm((current) => ({ ...current, precio_unitario: event.target.value }))} />
          </label>
          {!activeEditingId && (
            <label className="form-field">Stock inicial <span className="field-optional">(opcional)</span>
              <input type="number" min="0" step="1" value={visibleForm.stock_actual}
                disabled={!catalogBelongsToCurrentBusiness}
                placeholder="0"
                onChange={(event) => setForm((current) => ({ ...current, stock_actual: event.target.value }))} />
            </label>
          )}
          <div className="form-actions">
            {activeEditingId && <button className="btn-secondary" type="button" onClick={cancelEdit}>Cancelar</button>}
            <button className="btn-primary" type="submit" disabled={busy || !catalogBelongsToCurrentBusiness}>
              {busy ? 'Guardando...' : activeEditingId ? 'Guardar cambios' : 'Registrar producto'}
            </button>
          </div>
        </form>

        <section className="workspace-table product-catalog">
          <div className="table-header">
            <div><p className="panel-kicker">CATÁLOGO</p><h2>Catálogo de productos</h2></div>
            <div className="table-actions">
              <button
                className="btn-secondary"
                type="button"
                onClick={() => descargarCsv(
                  `reporte_inventario_${negocioId}.csv`,
                  ['ID', 'Nombre', 'Precio', 'Stock Actual', 'Estado'],
                  visibleProducts.map((p) => [
                    p.producto_id,
                    p.nombre,
                    Number(p.precio_unitario).toFixed(2),
                    p.stock_actual,
                    p.activo ? 'Activo' : 'Inactivo',
                  ]),
                )}
              >
                Exportar CSV
              </button>
              <button className="btn-secondary" type="button" onClick={imprimirReporte}>
                Imprimir / PDF
              </button>
            </div>
          </div>
          {(loading || !catalogBelongsToCurrentBusiness) && <p className="empty-state" role="status">Cargando productos...</p>}
          {!loading && catalogBelongsToCurrentBusiness && visibleProducts.map((product) => <div className="product-admin-row" key={product.producto_id}>
            <span className="row-number">#{product.producto_id}</span>
            <div><strong>{product.nombre}</strong><small>PROD-{product.producto_id}</small></div>
            <span>${Number(product.precio_unitario).toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
            <span>{product.stock_actual} unidades</span>
            <span className={`product-state ${product.activo ? 'is-active' : 'is-inactive'}`}>
              {product.activo ? 'Activo' : 'Inactivo'}
            </span>
            <div className="product-row-actions">
              <button className="btn-secondary" type="button" onClick={() => openKardex(product)}>Movimientos</button>
              <div className="row-menu" onClick={(event) => event.stopPropagation()}>
                <button
                  className="icon-button"
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={menuProductId === product.producto_id}
                  aria-label={`Más acciones para ${product.nombre}`}
                  onClick={() => setMenuProductId((id) => (id === product.producto_id ? null : product.producto_id))}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <circle cx="12" cy="5" r="1.8" fill="currentColor" />
                    <circle cx="12" cy="12" r="1.8" fill="currentColor" />
                    <circle cx="12" cy="19" r="1.8" fill="currentColor" />
                  </svg>
                </button>
                {menuProductId === product.producto_id && (
                  <div className="row-menu-list" role="menu">
                    <button className="row-menu-item" type="button" role="menuitem"
                      onClick={() => { setMenuProductId(null); edit(product) }}>Editar</button>
                    {product.activo && (
                      <button className="row-menu-item" type="button" role="menuitem" disabled={inventoryBusy}
                        onClick={(event) => { const trigger = event.currentTarget.closest('.row-menu')?.querySelector('.icon-button'); setMenuProductId(null); openInventoryOperation('entrada', product, trigger) }}>
                        Registrar entrada
                      </button>
                    )}
                    <button className="row-menu-item" type="button" role="menuitem" disabled={inventoryBusy}
                      onClick={(event) => { const trigger = event.currentTarget.closest('.row-menu')?.querySelector('.icon-button'); setMenuProductId(null); openInventoryOperation('ajuste', product, trigger) }}>
                      Ajustar saldo
                    </button>
                    <button className="row-menu-item" type="button" role="menuitem"
                      onClick={() => { setMenuProductId(null); openKardex(product) }}>Movimientos</button>
                    {product.activo && (
                      <button className="row-menu-item is-danger" type="button" role="menuitem"
                        onClick={() => { setMenuProductId(null); openBaja(product) }}>
                        Dar de baja
                      </button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>)}
          {!loading && catalogBelongsToCurrentBusiness && visibleProducts.length === 0
            && <p className="empty-state">Aún no hay productos. Registra el primero.</p>}
        </section>
      </div>

      {activeInventoryOperation && (
        <Modal
          title={activeInventoryOperation.type === 'entrada' ? 'Registrar entrada' : 'Ajustar saldo'}
          eyebrow="INVENTARIO"
          onClose={() => !inventoryBusy && closeInventoryOperation()}
        >
          <form onSubmit={submitInventory}>
            <p className="panel-description">
              {activeInventoryOperation.product.nombre} · saldo actual: {activeInventoryOperation.product.stock_actual} unidades.
              {activeInventoryOperation.type === 'ajuste' && ' Los ajustes descendentes requieren confirmación.'}
            </p>
            <label className="field-label" htmlFor="inventario-cantidad-input">
              {activeInventoryOperation.type === 'entrada' ? 'Cantidad' : 'Saldo objetivo'}
            </label>
            <input ref={inventoryInputRef} id="inventario-cantidad-input" className="field-input"
              type="number" min={activeInventoryOperation.type === 'entrada' ? '1' : '0'} step="1"
              value={inventoryForm.cantidad} required disabled={inventoryBusy}
              onChange={(event) => changeInventoryField('cantidad', event.target.value)} />
            <label className="field-label" htmlFor="inventario-motivo-input">Motivo</label>
            <textarea id="inventario-motivo-input" className="field-input" value={inventoryForm.motivo}
              required maxLength={500} rows="3" disabled={inventoryBusy}
              onChange={(event) => changeInventoryField('motivo', event.target.value)}
              placeholder="Describe la razón del movimiento" />
            {inventoryError && <p className="inline-error" role="alert">{inventoryError}</p>}
            <div className="modal-actions">
              <button className="btn-ghost" type="button" onClick={() => closeInventoryOperation()}
                disabled={inventoryBusy}>Cancelar</button>
              <button className="btn-primary" type="submit" disabled={inventoryBusy}>
                {inventoryBusy ? 'Guardando...' : activeInventoryOperation.type === 'entrada' ? 'Registrar entrada' : 'Confirmar ajuste'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {bajaProduct && (
        <Modal
          title={`Dar de baja: ${bajaProduct.nombre}`}
          onClose={() => !bajaBusy && setBajaProduct(null)}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault()
              const motivo = bajaMotivo.trim()
              if (!motivo) {
                setBajaError('El motivo de baja es obligatorio.')
                return
              }
              setBajaBusy(true)
              setBajaError('')
              try {
                await darBajaProducto(bajaProduct.producto_id, motivo, bajaKey.current)
                setBajaProduct(null)
                setBajaMotivo('')
                setMessage(`Producto ${bajaProduct.nombre} dado de baja.`)
                await refresh()
              } catch (err) {
                setBajaError(obtenerMensajeError(err, 'No se pudo dar de baja el producto.'))
              } finally {
                setBajaBusy(false)
              }
            }}
          >
            <p className="panel-description">
              El producto dejará de ofrecerse en nuevas ventas, pero permanecerá visible en históricos.
            </p>
            {bajaError && <p className="inline-error" role="alert">{bajaError}</p>}
            <label className="field-label" htmlFor="motivo-baja-input">Motivo de baja</label>
            <input
              id="motivo-baja-input"
              className="field-input"
              type="text"
              value={bajaMotivo}
              onChange={(e) => setBajaMotivo(e.target.value)}
              placeholder="Ej. Producto descontinuado"
              required
              disabled={bajaBusy}
            />
            <div className="modal-actions">
              <button className="btn-ghost" type="button" disabled={bajaBusy} onClick={() => setBajaProduct(null)}>
                Cancelar
              </button>
              <button className="btn-danger" type="submit" disabled={bajaBusy}>
                {bajaBusy ? 'Procesando...' : 'Confirmar baja'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {kardexProduct && (
        <Modal
          title={`Movimientos: ${kardexProduct.nombre}`}
          onClose={() => setKardexProduct(null)}
        >
          {kardexLoading && <p role="status">Cargando movimientos...</p>}
          {kardexError && <p className="inline-error" role="alert">{kardexError}</p>}
          {!kardexLoading && !kardexError && kardexMovimientos.length === 0 && (
            <p className="empty-state">Sin movimientos registrados.</p>
          )}
          {!kardexLoading && kardexMovimientos.length > 0 && (
            <div className="kardex-list">
              {kardexMovimientos.map((mov) => (
                <div key={mov.movimiento_id} className="kardex-row">
                  <span><strong>{mov.tipo_movimiento}</strong> ({mov.cantidad})</span>
                  <span>Saldo: {mov.saldo_anterior ?? '—'} → {mov.saldo_resultante ?? '—'}</span>
                  <small>{mov.fecha_hora ? new Date(mov.fecha_hora).toLocaleString('es-MX') : ''}</small>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
