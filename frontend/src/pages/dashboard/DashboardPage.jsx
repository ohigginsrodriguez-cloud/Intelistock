import { useEffect, useMemo, useState } from 'react'
import { listarProductos, normalizarProducto } from '../../routes/api'

export default function DashboardPage({ query, onRefresh, onOpenModal, updated, negocioId, negocio, onNavigate }) {
  const [products, setProducts] = useState([])
  const [status, setStatus] = useState('loading')
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    listarProductos(negocioId)
      .then((data) => {
        if (cancelled) return
        setProducts(data.map(normalizarProducto))
        setStatus('ready')
        setError('')
      })
      .catch((err) => {
        if (cancelled) return
        setProducts([])
        setStatus('error')
        setError(err.message)
      })
    return () => { cancelled = true }
  }, [updated, negocioId])

  const visible = useMemo(
    () => products.filter((product) =>
      `${product.name} ${product.sku}`.toLowerCase().includes(query.toLowerCase())
    ),
    [products, query]
  )
  const stockTotal = products.reduce((sum, product) => sum + product.available, 0)
  const valorInventario = products.reduce((sum, product) => sum + product.precio_unitario * product.available, 0)

  return (
    <div className="page-content">
      <section className="welcome-row dashboard-welcome">
        <div>
          <p className="eyebrow">RESUMEN OPERATIVO</p>
          <h1>{negocio?.nombre || 'Tu inventario'}</h1>
          <p className="subtitle">Una vista rápida de lo disponible y las acciones que puedes tomar hoy.</p>
        </div>
        <div className="hero-actions">
          <button className="outline-button" onClick={() => onNavigate('Predicciones')}>Ver predicciones</button>
          <button className="refresh-button" onClick={() => onNavigate('Ventas')}>Registrar venta</button>
        </div>
      </section>

      {status === 'error' && <div className="notice notice-danger" role="alert">{error}</div>}
      {status === 'loading' && <div className="notice notice-info" role="status">Cargando productos...</div>}
      {status === 'ready' && (
        <>
          <section className="metric-grid summary-grid">
            <article className="metric-card">
              <div className="metric-heading"><span>VALOR POTENCIAL DE VENTA</span><span className="metric-symbol">$</span></div>
              <strong>${valorInventario.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</strong>
              <p>Stock actual a precio de venta; no representa costo contable</p>
            </article>
            <article className="metric-card">
              <div className="metric-heading"><span>PRODUCTOS</span><span className="metric-symbol">#</span></div>
              <strong>{products.length}</strong>
              <p>En el catálogo</p>
            </article>
            <article className="metric-card">
              <div className="metric-heading"><span>UNIDADES DISPONIBLES</span><span className="metric-symbol">∑</span></div>
              <strong>{stockTotal}</strong>
              <p>Stock agregado; aún sin almacenes</p>
            </article>
            <article className="metric-card metric-action">
              <div className="metric-heading"><span>ESTADO DE DATOS</span></div>
              <strong className="metric-status"><i /> Sincronizado</strong>
              <button className="text-button" onClick={onRefresh} disabled={status === 'loading'}>
                {status === 'loading' ? 'Actualizando...' : updated ? 'Actualizado' : 'Actualizar datos'}
              </button>
            </article>
          </section>
          <section className="action-strip" aria-label="Acciones rápidas">
            <div><span className="action-number">01</span><div><strong>Registra una venta</strong><small>Descuenta stock y genera un ticket.</small></div></div>
            <button className="outline-button" onClick={() => onNavigate('Ventas')}>Ir a ventas</button>
            <div><span className="action-number">02</span><div><strong>Analiza la demanda</strong><small>Consulta modelos experimentales por producto.</small></div></div>
            <button className="outline-button" onClick={() => onNavigate('Predicciones')}>Ir a análisis</button>
          </section>
          <div className="notice notice-neutral">
            <strong>Stock agregado.</strong> Los umbrales y la distribución por almacén aún no están definidos.
          </div>
          <section className="workspace-table">
            <div className="table-header">
              <div><p className="panel-kicker">INVENTARIO ACTUAL</p><h2>Productos</h2></div>
              <span>{visible.length} registros</span>
            </div>
            {visible.map((product, index) => (
              <button className="workspace-row" key={product.id} type="button"
                onClick={() => onOpenModal({
                  eyebrow: product.sku, title: product.name,
                  children: <p>{product.available} unidades disponibles · ${product.precio_unitario.toLocaleString('es-MX')} por unidad</p>,
                })}>
                <span className="row-number">{String(index + 1).padStart(2, '0')}</span>
                <strong>{product.name}</strong><span>{product.sku}</span>
                <span>{product.available} unidades</span>
              </button>
            ))}
            {visible.length === 0 && <p className="panel-description">Sin productos para mostrar.</p>}
          </section>
        </>
      )}
    </div>
  )
}
