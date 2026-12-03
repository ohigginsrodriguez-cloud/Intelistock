import { useCallback, useEffect, useState } from 'react'
import { crearProducto, editarProducto, listarProductos } from '../../routes/api'

const emptyForm = { nombre: '', precio_unitario: '', stock_actual: '0' }

export default function ProductsPage({ negocioId }) {
  const [products, setProducts] = useState([])
  const [form, setForm] = useState(emptyForm)
  const [editingId, setEditingId] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const refresh = useCallback(async () => {
    try {
      setProducts(await listarProductos(negocioId))
      setError('')
    } catch (err) {
      setProducts([])
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [negocioId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga asíncrona inicial del catálogo
    refresh()
  }, [refresh])

  const cancelEdit = () => {
    setEditingId(null)
    setForm(emptyForm)
  }

  const edit = (product) => {
    setEditingId(product.producto_id)
    setForm({
      nombre: product.nombre,
      precio_unitario: String(product.precio_unitario),
      stock_actual: String(product.stock_actual),
    })
    setMessage('')
    setError('')
  }

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      if (editingId) {
        await editarProducto(negocioId, editingId, {
          nombre: form.nombre,
          precio_unitario: Number(form.precio_unitario),
        })
        setMessage('Producto actualizado.')
      } else {
        await crearProducto(negocioId, {
          nombre: form.nombre,
          precio_unitario: Number(form.precio_unitario),
          stock_actual: Number(form.stock_actual),
        })
        setMessage('Producto registrado.')
      }
      cancelEdit()
      await refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page-content workspace-page">
      <section className="workspace-hero">
        <div>
          <p className="eyebrow">CATÁLOGO DEL NEGOCIO</p>
          <h1>Productos</h1>
          <p className="subtitle">Registra los artículos que después estarán disponibles al capturar ventas.</p>
        </div>
        <span className="status-chip info"><i /><span>{products.length} productos</span></span>
      </section>

      {error && <p className="notice notice-danger" role="alert">{error}</p>}
      {message && <p className="notice notice-success" role="status">{message}</p>}

      <div className="product-admin-grid">
        <form className="panel product-form" onSubmit={submit}>
          <div>
            <p className="panel-kicker">{editingId ? 'EDICIÓN' : 'NUEVO PRODUCTO'}</p>
            <h2>{editingId ? 'Editar producto' : 'Registrar producto'}</h2>
            <p className="panel-description">
              {editingId
                ? 'El stock no se modifica aquí; los ajustes de inventario siguen pendientes de definición.'
                : 'El stock inicial solo se establece al crear el producto.'}
            </p>
          </div>
          <label className="form-field">Nombre
            <input value={form.nombre} required maxLength={150} autoComplete="off"
              onChange={(event) => setForm((current) => ({ ...current, nombre: event.target.value }))}
              placeholder="Ej. Café molido 250 g" />
          </label>
          <label className="form-field">Precio unitario
            <input type="number" min="0" step="0.01" value={form.precio_unitario} required
              onChange={(event) => setForm((current) => ({ ...current, precio_unitario: event.target.value }))} />
          </label>
          {!editingId && <label className="form-field">Stock inicial
            <input type="number" min="0" step="1" value={form.stock_actual} required
              onChange={(event) => setForm((current) => ({ ...current, stock_actual: event.target.value }))} />
          </label>}
          <div className="form-actions">
            {editingId && <button className="outline-button" type="button" onClick={cancelEdit}>Cancelar</button>}
            <button className="refresh-button" type="submit" disabled={busy}>
              {busy ? 'Guardando...' : editingId ? 'Guardar cambios' : 'Registrar producto'}
            </button>
          </div>
        </form>

        <section className="workspace-table product-catalog">
          <div className="table-header">
            <div><p className="panel-kicker">CATÁLOGO</p><h2>Productos disponibles</h2></div>
            <span>Nombre, precio y stock agregado</span>
          </div>
          {loading && <p className="empty-state" role="status">Cargando productos...</p>}
          {!loading && products.map((product) => <div className="product-admin-row" key={product.producto_id}>
            <span className="row-number">#{product.producto_id}</span>
            <div><strong>{product.nombre}</strong><small>PROD-{product.producto_id}</small></div>
            <span>${Number(product.precio_unitario).toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
            <span>{product.stock_actual} unidades</span>
            <button className="outline-button" type="button" onClick={() => edit(product)}>Editar</button>
          </div>)}
          {!loading && products.length === 0 && <p className="empty-state">Aún no hay productos. Registra el primero.</p>}
        </section>
      </div>
    </div>
  )
}
