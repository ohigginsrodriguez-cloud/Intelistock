import { useEffect, useState, useCallback, useRef } from 'react'
import { listarProductos, listarVentas, importarVentas, normalizarVenta, registrarVenta } from '../../routes/api'

const dataSourceChip = {
  backend: { label: 'Sincronizado', cls: 'ok' },
  empty: { label: 'Sin datos', cls: 'wait' },
  loading: { label: 'Cargando', cls: 'loading' },
  error: { label: 'Sin conexión', cls: 'warn' },
}

export default function HistoricalPage({ negocioId, canImport }) {
  const [ventas, setVentas] = useState([])
  const [dataSource, setDataSource] = useState('loading')
  const [error, setError] = useState(null)
  const [uploadStatus, setUploadStatus] = useState('')
  const [uploading, setUploading] = useState(false)
  const [products, setProducts] = useState([])
  const [productId, setProductId] = useState('')
  const [quantity, setQuantity] = useState(1)
  const [saleStatus, setSaleStatus] = useState('')
  const [registering, setRegistering] = useState(false)
  const saleKey = useRef(null)
  const availableProducts = products.filter((product) => product.stock_actual > 0)
  const selectedProduct = availableProducts.find(
    (product) => String(product.producto_id) === String(productId)
  ) || availableProducts[0]
  const saleTotal = Number(selectedProduct?.precio_unitario || 0) * Number(quantity || 0)

  const cargarVentas = useCallback(async () => {
    setError(null)
    try {
      const data = await listarVentas(negocioId)
      if (Array.isArray(data) && data.length > 0) {
        setVentas(data.map(normalizarVenta))
        setDataSource('backend')
      } else if (Array.isArray(data)) {
        setVentas([])
        setDataSource('empty')
      }
    } catch (err) {
      setVentas([])
      setDataSource('error')
      setError(err.message || 'No se pudo cargar el historial.')
    }
  }, [negocioId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga asincrona inicial del historial
    cargarVentas()
  }, [cargarVentas])

  const cargarProductos = useCallback(async () => {
    try {
      setProducts(await listarProductos(negocioId))
    } catch (err) {
      setProducts([])
      setSaleStatus(err.message)
    }
  }, [negocioId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga asíncrona del catálogo
    cargarProductos()
  }, [cargarProductos])

  const handleSale = async (event) => {
    event.preventDefault()
    setRegistering(true)
    setSaleStatus('')
    try {
      saleKey.current ||= crypto.randomUUID()
      const sale = await registrarVenta(
        negocioId, productId || availableProducts[0]?.producto_id,
        quantity, saleKey.current,
      )
      saleKey.current = null
      setSaleStatus(`Venta #${sale.venta_id} registrada por $${Number(sale.total).toLocaleString('es-MX', { minimumFractionDigits: 2 })}.`)
      setProductId('')
      await Promise.all([cargarProductos(), cargarVentas()])
    } catch (err) {
      setSaleStatus(`Error: ${err.message}`)
    } finally {
      setRegistering(false)
    }
  }

  const handleUpload = async (file) => {
    if (!file) return
    setUploading(true)
    setUploadStatus('')
    try {
      const result = await importarVentas(negocioId, file)
      setUploadStatus(`${result.filas_procesadas || 0} filas importadas correctamente.`)
      await cargarVentas()
    } catch (err) {
      setUploadStatus(`Error: ${err.message}`)
    } finally {
      setUploading(false)
    }
  }

  const totalVentas = ventas.length
  const totalIngresos = ventas.reduce((sum, v) => sum + v.total, 0)
  const ingresosFormateados = `$${Number(totalIngresos).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
  const chip = dataSourceChip[dataSource]

  return (
    <div className="page-content">
      <div className="workspace-hero">
        <div>
          <p className="eyebrow">OPERACIÓN DIARIA</p>
          <h1>Ventas</h1>
          <p className="subtitle">Registra movimientos actuales y conserva el historial del negocio.</p>
        </div>
        <span className={`status-chip ${chip.cls}`}><i /><span>{chip.label}</span></span>
      </div>

      <section className="workspace-cards">
        <article className="workspace-card"><span>VENTAS VISIBLES</span><strong>{dataSource === 'loading' || dataSource === 'error' ? '—' : totalVentas}</strong><small>últimos registros cargados</small></article>
        <article className="workspace-card"><span>INGRESOS VISIBLES</span><strong>{dataSource === 'loading' || dataSource === 'error' ? '—' : ingresosFormateados}</strong><small>en los registros visibles</small></article>
        <article className="workspace-card"><span>ESTADO</span><strong>{dataSource === 'backend' ? 'Activo' : dataSource === 'empty' ? 'Sin ventas' : dataSource === 'loading' ? 'Cargando' : 'Error'}</strong></article>
      </section>

      {dataSource === 'empty' && (
        <div className="notice notice-info">
          <span className="status-pulse" />
          <span>No hay ventas registradas todavía. Registra la primera{canImport ? ' o importa un archivo histórico' : ''}.</span>
        </div>
      )}

      {error && (
        <div className="notice notice-danger" role="alert">
          <span>⚠</span><span>{error}</span>
          <button onClick={cargarVentas}>Reintentar</button>
        </div>
      )}

      <div className="data-grid">
        <section className="panel data-card sale-card">
          <div className="step-heading"><span>01</span><div><p className="panel-kicker">VENTA ACTUAL</p><h2>Registrar venta</h2></div></div>
          <p className="panel-description">Las ventas actuales descuentan stock agregado. El historial importado no lo descuenta.</p>
          <form className="sale-form" onSubmit={handleSale}>
            <label>Producto
              <select value={productId || availableProducts[0]?.producto_id || ''} required
                onChange={(event) => { saleKey.current = null; setProductId(event.target.value) }}>
                {availableProducts.map((product) => (
                  <option key={product.producto_id} value={product.producto_id}>
                    {product.nombre} · {product.stock_actual} disponibles
                  </option>
                ))}
              </select>
            </label>
            <label>Cantidad
              <input type="number" min="1" step="1" value={quantity}
                onChange={(event) => { saleKey.current = null; setQuantity(event.target.value) }} required />
            </label>
            <div className="sale-preview">
              <div><span>Disponible</span><strong>{selectedProduct?.stock_actual ?? 0} unidades</strong></div>
              <div><span>Precio unitario</span><strong>${Number(selectedProduct?.precio_unitario || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}</strong></div>
              <div className="sale-total"><span>Total estimado</span><strong>${saleTotal.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</strong></div>
            </div>
            <button type="submit" className="refresh-button"
              disabled={registering || availableProducts.length === 0}>
              {registering ? 'Registrando...' : 'Registrar venta'}
            </button>
            {saleStatus && <p className={saleStatus.startsWith('Error') ? 'form-message err' : 'form-message ok'} role={saleStatus.startsWith('Error') ? 'alert' : 'status'}>{saleStatus}</p>}
          </form>
        </section>
        {canImport && <section className="panel data-card import-card">
          <div className="step-heading"><span>02</span><div><p className="panel-kicker">DATOS HISTÓRICOS</p><h2>Importar archivo</h2></div></div>
          <p className="panel-description">Alimenta el análisis sin modificar las existencias actuales.</p>
          <div className="upload-zone">
            <span className="upload-icon">⇧</span>
            <strong>Selecciona tu archivo de ventas</strong>
            <small>CSV o Excel · la importación no descuenta stock</small>
            <label className="outline-button">
              {uploading ? 'Subiendo...' : 'Elegir archivo'}
              <input type="file" accept=".xlsx,.csv" style={{ display: 'none' }} onChange={(e) => handleUpload(e.target.files?.[0])} disabled={uploading} />
            </label>
            {uploadStatus && <small role={uploadStatus.startsWith('Error') ? 'alert' : 'status'} className={`upload-status ${uploadStatus.startsWith('Error') ? 'err' : 'ok'}`}>{uploadStatus}</small>}
          </div>
        </section>}
      </div>

      {ventas.length > 0 && (
        <div className="workspace-table ventas-table">
          <div className="table-header">
            <div>
              <p className="panel-kicker">VENTAS REGISTRADAS</p>
              <h2>Historial reciente</h2>
            </div>
          </div>
          <div className="ventas-header">
            <span>ID</span>
            <span>FECHA</span>
            <span style={{ textAlign: 'right' }}>TOTAL</span>
          </div>
          {ventas.slice(0, 50).map((venta) => (
            <div className="ventas-row" key={venta.id}>
              <code>#{venta.id}</code>
              <span>{new Date(venta.fecha).toLocaleDateString('es-MX', { year: 'numeric', month: 'short', day: 'numeric' })}</span>
              <span>${Number(venta.total).toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
            </div>
          ))}
          {ventas.length > 50 && <div className="ventas-footer">Mostrando 50 de {ventas.length} registros</div>}
        </div>
      )}
    </div>
  )
}
