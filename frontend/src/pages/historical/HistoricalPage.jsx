import { useEffect, useState, useCallback, useRef } from 'react'
import {
  anularVenta, importarVentas, listarProductos, listarVentas, normalizarVenta, obtenerMensajeError,
  obtenerVenta, registrarVenta, registrarVentaHistorica, validarImportacionVentas,
} from '../../routes/api'
import Modal from '../../components/ui/Modal'
import ProductPicker from '../../components/ui/ProductPicker'
import { descargarCsv, imprimirReporte } from '../../utils/exportReport'

const SALES_PAGE_SIZE = 10

const dataSourceChip = {
  backend: { label: 'Sincronizado', cls: 'ok' },
  empty: { label: 'Sin datos', cls: 'wait' },
  loading: { label: 'Cargando', cls: 'loading' },
  error: { label: 'Sin conexión', cls: 'warn' },
}

const fechaLocalISO = (fecha = new Date()) => (
  `${fecha.getFullYear()}-${String(fecha.getMonth() + 1).padStart(2, '0')}-${String(fecha.getDate()).padStart(2, '0')}`
)


export default function HistoricalPage({ negocioId, canImport }) {
  const [entryMode, setEntryMode] = useState('current')
  const [ventas, setVentas] = useState([])
  const [dataSource, setDataSource] = useState('loading')
  const [error, setError] = useState(null)
  const [productsError, setProductsError] = useState('')
  const [uploadStatus, setUploadStatus] = useState(null)
  const [selectedFile, setSelectedFile] = useState(null)
  const [importPreview, setImportPreview] = useState(null)
  const [validating, setValidating] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [products, setProducts] = useState([])
  const [saleLines, setSaleLines] = useState([{ producto_id: '', cantidad: 1 }])
  const [saleStatus, setSaleStatus] = useState(null)
  const [registering, setRegistering] = useState(false)
  const [historicalDate, setHistoricalDate] = useState(() => fechaLocalISO())
  const [historicalLines, setHistoricalLines] = useState([
    { producto_id: '', cantidad: 1, precio_unitario: '' },
  ])
  const [historicalStatus, setHistoricalStatus] = useState(null)
  const [registeringHistory, setRegisteringHistory] = useState(false)
  const [expandedSaleId, setExpandedSaleId] = useState(null)
  const [saleDetails, setSaleDetails] = useState({})
  const [detailError, setDetailError] = useState('')
  const [loadingDetail, setLoadingDetail] = useState(null)
  const [salesOffset, setSalesOffset] = useState(0)
  const [salesRequestOffset, setSalesRequestOffset] = useState(0)
  const [hasNextSalesPage, setHasNextSalesPage] = useState(false)
  const [ventaAAnular, setVentaAAnular] = useState(null)
  const [motivoAnulacion, setMotivoAnulacion] = useState('')
  const [anulando, setAnulando] = useState(false)
  const [anulacionError, setAnulacionError] = useState('')
  const cancelKey = useRef(null)
  const saleKey = useRef(null)
  const historicalKey = useRef(null)
  const fileInput = useRef(null)
  const tabRefs = useRef([])
  const salesLoadRequest = useRef(0)
  const availableProducts = products.filter((product) => product.activo !== false && product.stock_actual > 0)
  const saleTotal = saleLines.reduce((sum, line) => {
    const product = availableProducts.find(
      (item) => String(item.producto_id) === String(line.producto_id)
    )
    return sum + Number(product?.precio_unitario || 0) * Number(line.cantidad || 0)
  }, 0)

  const cargarVentas = useCallback(async (offset, clearCurrent = false) => {
    const requestId = ++salesLoadRequest.current
    setError(null)
    setDataSource('loading')
    setSalesRequestOffset(offset)
    setExpandedSaleId(null)
    setDetailError('')
    if (clearCurrent) {
      setVentas([])
      setSalesOffset(offset)
      setSalesRequestOffset(offset)
      setHasNextSalesPage(false)
      setSaleDetails({})
    }
    try {
      const data = await listarVentas(negocioId, SALES_PAGE_SIZE, offset)
      if (requestId !== salesLoadRequest.current) return
      if (Array.isArray(data) && data.length > 0) {
        setVentas(data.map(normalizarVenta))
        setSalesOffset(offset)
        setHasNextSalesPage(data.length === SALES_PAGE_SIZE)
        setDataSource('backend')
      } else if (Array.isArray(data)) {
        if (offset === 0) {
          setVentas([])
          setSalesOffset(0)
          setDataSource('empty')
        } else {
          setDataSource('backend')
        }
        setHasNextSalesPage(false)
      }
    } catch (err) {
      if (requestId !== salesLoadRequest.current) return
      if (clearCurrent) setVentas([])
      setDataSource('error')
      setError(obtenerMensajeError(err, 'No se pudo cargar el historial.'))
    }
  }, [negocioId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reinicia y carga el historial del negocio activo
    cargarVentas(0, true)
    return () => {
      salesLoadRequest.current += 1
    }
  }, [cargarVentas])

  const recargarPrimeraPagina = async () => {
    await cargarVentas(0)
  }

  const irAPaginaVentas = (offset) => {
    cargarVentas(offset)
  }

  const cargarProductos = useCallback(async () => {
    setProductsError('')
    try {
      const data = await listarProductos(negocioId)
      setProducts(data)
      const available = data.filter((product) => product.stock_actual > 0)
      if (available.length > 0) {
        setSaleLines((current) => current.map((line, index) => (
          index === 0 && !line.producto_id
            ? { producto_id: String(available[0].producto_id), cantidad: line.cantidad }
            : line
        )))
      }
      if (data.length > 0) {
        setHistoricalLines((current) => current.map((line, index) => (
          index === 0 && !line.producto_id
            ? {
                producto_id: String(data[0].producto_id),
                cantidad: line.cantidad,
                precio_unitario: String(data[0].precio_unitario),
              }
            : line
        )))
      }
      return data
    } catch (err) {
      setProducts([])
      setProductsError(obtenerMensajeError(err, 'No se pudo cargar el catálogo de productos.'))
      return []
    }
  }, [negocioId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga asíncrona del catálogo
    cargarProductos()
  }, [cargarProductos])

  const handleSale = async (event) => {
    event.preventDefault()
    setRegistering(true)
    setSaleStatus(null)
    try {
      saleKey.current ||= crypto.randomUUID()
      const sale = await registrarVenta(negocioId, saleLines, saleKey.current)
      saleKey.current = null
      setSaleStatus({
        type: 'ok',
        text: `Venta #${sale.venta_id} registrada por $${Number(sale.total).toLocaleString('es-MX', { minimumFractionDigits: 2 })}.`,
      })
      const refreshed = await cargarProductos()
      const first = refreshed.find((product) => product.stock_actual > 0)
      setSaleLines([{ producto_id: first ? String(first.producto_id) : '', cantidad: 1 }])
      await recargarPrimeraPagina()
    } catch (err) {
      setSaleStatus({ type: 'err', text: `Error: ${obtenerMensajeError(err)}` })
    } finally {
      setRegistering(false)
    }
  }

  const updateSaleLine = (index, field, value) => {
    saleKey.current = null
    setSaleLines((current) => current.map((line, position) => (
      position === index ? { ...line, [field]: value } : line
    )))
  }

  const addSaleLine = () => {
    const used = new Set(saleLines.map((line) => String(line.producto_id)))
    const product = availableProducts.find(
      (item) => !used.has(String(item.producto_id))
    )
    if (!product) return
    saleKey.current = null
    setSaleLines((current) => [...current, {
      producto_id: String(product.producto_id),
      cantidad: 1,
    }])
  }

  const removeSaleLine = (index) => {
    saleKey.current = null
    setSaleLines((current) => current.filter((_, position) => position !== index))
  }

  const selectFile = async (file) => {
    if (!file) return
    setSelectedFile(file)
    setImportPreview(null)
    setValidating(true)
    setUploadStatus(null)
    try {
      setImportPreview(await validarImportacionVentas(negocioId, file))
    } catch (err) {
      setUploadStatus({ type: 'err', text: `Error: ${obtenerMensajeError(err)}` })
    } finally {
      setValidating(false)
    }
  }

  const updateHistoricalLine = (index, field, value) => {
    historicalKey.current = null
    setHistoricalLines((current) => current.map((line, position) => {
      if (position !== index) return line
      if (field !== 'producto_id') return { ...line, [field]: value }
      const product = products.find((item) => String(item.producto_id) === String(value))
      return {
        ...line,
        producto_id: value,
        precio_unitario: String(product?.precio_unitario ?? ''),
      }
    }))
  }

  const addHistoricalLine = () => {
    const used = new Set(historicalLines.map((line) => String(line.producto_id)))
    const product = products.find((item) => !used.has(String(item.producto_id)))
    if (!product) return
    historicalKey.current = null
    setHistoricalLines((current) => [...current, {
      producto_id: String(product.producto_id),
      cantidad: 1,
      precio_unitario: String(product.precio_unitario),
    }])
  }

  const removeHistoricalLine = (index) => {
    historicalKey.current = null
    setHistoricalLines((current) => current.filter((_, position) => position !== index))
  }

  const handleHistoricalSale = async (event) => {
    event.preventDefault()
    setRegisteringHistory(true)
    setHistoricalStatus(null)
    try {
      historicalKey.current ||= crypto.randomUUID()
      const sale = await registrarVentaHistorica(
        negocioId, historicalDate, historicalLines, historicalKey.current,
      )
      historicalKey.current = null
      setHistoricalStatus({
        type: 'ok',
        text: `Ticket histórico #${sale.venta_id} registrado sin modificar existencias.`,
      })
      const first = products[0]
      setHistoricalLines([{
        producto_id: first ? String(first.producto_id) : '',
        cantidad: 1,
        precio_unitario: first ? String(first.precio_unitario) : '',
      }])
      await recargarPrimeraPagina()
    } catch (err) {
      setHistoricalStatus({ type: 'err', text: `Error: ${obtenerMensajeError(err)}` })
    } finally {
      setRegisteringHistory(false)
    }
  }

  const confirmUpload = async () => {
    if (!selectedFile || !importPreview) return
    setUploading(true)
    setUploadStatus(null)
    try {
      const result = await importarVentas(negocioId, selectedFile)
      const inserted = result.insertadas || 0
      const omitted = result.omitidas || 0
      setUploadStatus({
        type: 'ok',
        text: `${inserted} ${inserted === 1 ? 'fila importada' : 'filas importadas'}${omitted ? `; ${omitted} ${omitted === 1 ? 'omitida' : 'omitidas'}` : ''}.`,
      })
      setSelectedFile(null)
      setImportPreview(null)
      if (fileInput.current) fileInput.current.value = ''
      await recargarPrimeraPagina()
    } catch (err) {
      setUploadStatus({ type: 'err', text: `Error: ${obtenerMensajeError(err)}` })
    } finally {
      setUploading(false)
    }
  }

  const downloadTemplate = () => {
    const examples = products.slice(0, 2)
    const rows = examples.length > 0
      ? examples.map((product, index) => `2026-01-${String(index + 1).padStart(2, '0')},"${product.nombre.replaceAll('"', '""')}",1,${product.precio_unitario}`)
      : ['2026-01-01,"NOMBRE EXACTO DEL PRODUCTO",1,0']
    const blob = new Blob([`\uFEFFfecha,producto,cantidad,precio_unitario\n${rows.join('\n')}\n`], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'plantilla_ventas_historicas.csv'
    link.click()
    URL.revokeObjectURL(url)
  }

  const toggleSale = async (saleId) => {
    if (expandedSaleId === saleId) {
      setExpandedSaleId(null)
      return
    }
    setExpandedSaleId(saleId)
    setDetailError('')
    if (saleDetails[saleId]) return
    setLoadingDetail(saleId)
    try {
      const detail = await obtenerVenta(saleId)
      setSaleDetails((current) => ({ ...current, [saleId]: detail }))
    } catch (err) {
      setDetailError(obtenerMensajeError(err, 'No se pudo cargar el detalle del ticket.'))
    } finally {
      setLoadingDetail(null)
    }
  }

  const productName = (productId) => (
    products.find((product) => product.producto_id === productId)?.nombre || `Producto #${productId}`
  )

  const entryModes = [
    { id: 'current', label: 'Venta actual' },
    { id: 'manual', label: 'Histórico manual' },
    { id: 'file', label: 'Importar archivo' },
  ]
  const selectEntryMode = (mode) => setEntryMode(mode)
  const handleTabKeyDown = (event, index) => {
    const lastIndex = entryModes.length - 1
    let nextIndex
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = index === lastIndex ? 0 : index + 1
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = index === 0 ? lastIndex : index - 1
    } else if (event.key === 'Home') {
      nextIndex = 0
    } else if (event.key === 'End') {
      nextIndex = lastIndex
    } else {
      return
    }
    event.preventDefault()
    selectEntryMode(entryModes[nextIndex].id)
    tabRefs.current[nextIndex]?.focus()
  }

  const totalVentas = ventas.length
  const ventasVigentes = ventas.filter((v) => v.estado !== 'anulada')
  const totalIngresos = ventasVigentes.reduce((sum, v) => sum + v.total, 0)
  const ingresosFormateados = `$${Number(totalIngresos).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

  const abrirAnulacion = (venta) => {
    setVentaAAnular(venta)
    setMotivoAnulacion('')
    setAnulacionError('')
    cancelKey.current = crypto.randomUUID()
  }

  const confirmarAnulacion = async (e) => {
    e.preventDefault()
    if (!ventaAAnular) return
    const motivo = motivoAnulacion.trim()
    if (!motivo) {
      setAnulacionError('El motivo de anulación es obligatorio.')
      return
    }
    setAnulando(true)
    setAnulacionError('')
    try {
      await anularVenta(ventaAAnular.id, motivo, cancelKey.current)
      setVentaAAnular(null)
      setMotivoAnulacion('')
      await cargarVentas(salesOffset, false)
      await cargarProductos()
    } catch (err) {
      setAnulacionError(obtenerMensajeError(err, 'No se pudo anular la venta.'))
    } finally {
      setAnulando(false)
    }
  }

  const exportarVentasCsv = () => {
    descargarCsv(
      `reporte_ventas_${negocioId}.csv`,
      ['Ticket', 'Fecha', 'Tipo', 'Estado', 'Total', 'Motivo Anulación'],
      ventas.map((v) => [
        `#${v.id}`,
        v.fecha,
        v.tipo_venta || 'actual',
        v.estado || 'vigente',
        Number(v.total).toFixed(2),
        v.motivo_anulacion || '',
      ]),
    )
  }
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
        <article className="workspace-card"><span>VENTAS VISIBLES</span><strong>{dataSource === 'loading' || dataSource === 'error' ? '—' : totalVentas}</strong><small>últimos {SALES_PAGE_SIZE} registros cargados</small></article>
        <article className="workspace-card"><span>INGRESOS VISIBLES</span><strong>{dataSource === 'loading' || dataSource === 'error' ? '—' : ingresosFormateados}</strong><small>de los últimos {SALES_PAGE_SIZE} registros visibles; no es el total histórico de Mi negocio</small></article>
        <article className="workspace-card"><span>ESTADO</span><strong>{dataSource === 'backend' ? 'Activo' : dataSource === 'empty' ? 'Sin ventas' : dataSource === 'loading' ? 'Cargando' : 'Error'}</strong></article>
      </section>

      {dataSource === 'empty' && (
        <div className="notice notice-info">
          <span className="status-pulse" />
          <span>No hay ventas registradas todavía. Registra la primera{canImport ? ', captura tu libreta o importa un archivo histórico' : ''}.</span>
        </div>
      )}

      {error && (
        <div className="notice notice-danger" role="alert">
          <span>⚠</span><span>{error}</span>
          <button type="button" onClick={() => cargarVentas(salesRequestOffset)}>Reintentar</button>
        </div>
      )}

      {productsError && (
        <div className="notice notice-danger" role="alert">
          <span>⚠</span><span>{productsError}</span>
          <button type="button" onClick={cargarProductos}>Reintentar</button>
        </div>
      )}

      {canImport && <div className="operation-tabs" role="tablist" aria-label="Tipo de captura">
        {entryModes.map((mode, index) => (
          <button
            key={mode.id}
            ref={(element) => { tabRefs.current[index] = element }}
            type="button"
            id={`sales-tab-${mode.id}`}
            role="tab"
            aria-selected={entryMode === mode.id}
            aria-controls={`sales-panel-${mode.id}`}
            tabIndex={entryMode === mode.id ? 0 : -1}
            className={entryMode === mode.id ? 'active' : ''}
            onClick={() => selectEntryMode(mode.id)}
            onKeyDown={(event) => handleTabKeyDown(event, index)}
          >
            {mode.label}
          </button>
        ))}
      </div>}

      <div className="sales-layout">
        <div className="sales-entry-column">
      <div className="data-workflow">
        <section
          id={canImport ? 'sales-panel-current' : undefined}
          className="panel data-card sale-card"
          role={canImport ? 'tabpanel' : undefined}
          aria-labelledby={canImport ? 'sales-tab-current' : undefined}
          hidden={canImport && entryMode !== 'current'}
        >
          <div className="step-heading"><span>01</span><div><p className="panel-kicker">VENTA ACTUAL</p><h2>Registrar venta</h2></div></div>
          <p className="panel-description">Agrega todos los productos del ticket. La venta descuenta el stock de cada línea en una sola operación.</p>
          <form className="sale-form" onSubmit={handleSale}>
            <div className="current-sale-lines">
              {saleLines.map((line, index) => {
                const product = availableProducts.find(
                  (item) => String(item.producto_id) === String(line.producto_id)
                )
                const subtotal = Number(product?.precio_unitario || 0) * Number(line.cantidad || 0)
                return <div className="current-sale-line" key={index}>
                  <label className="sale-line-product">Producto
                    <ProductPicker
                      products={availableProducts}
                      value={line.producto_id}
                      onChange={(productoId) => updateSaleLine(index, 'producto_id', productoId)}
                      disabledIds={saleLines
                        .filter((_, position) => position !== index)
                        .map((other) => other.producto_id)
                        .filter(Boolean)}
                      ariaLabel={`Producto de venta ${index + 1}`}
                      required
                    />
                  </label>
                  <div className="sale-line-fields">
                    <label className="sale-line-field">Cantidad
                      <input type="number" min="1" max={product?.stock_actual || undefined} step="1" value={line.cantidad}
                        aria-label={`Cantidad de venta ${index + 1}`} onChange={(event) => updateSaleLine(index, 'cantidad', event.target.value)} required />
                    </label>
                    <div className="line-subtotal"><span>Precio unitario</span><small>${Number(product?.precio_unitario || 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })} c/u</small><strong>Subtotal ${subtotal.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</strong></div>
                    <button className="btn-danger-ghost sale-line-remove" type="button" aria-label={`Quitar producto ${index + 1}`}
                      disabled={saleLines.length === 1} onClick={() => removeSaleLine(index)}>Quitar</button>
                  </div>
                </div>
              })}
            </div>
            <button className="btn-secondary add-line-button" type="button"
              disabled={saleLines.length >= availableProducts.length} onClick={addSaleLine}>Agregar otro producto</button>
            <div className="sale-checkout-row">
              <div className="sale-ticket-total"><span>{saleLines.length} {saleLines.length === 1 ? 'producto' : 'productos'}</span><strong>Total: ${saleTotal.toLocaleString('es-MX', { minimumFractionDigits: 2 })}</strong></div>
              <button type="submit" className="btn-primary sale-submit"
                disabled={registering || availableProducts.length === 0}>
                {registering ? 'Registrando...' : 'Registrar venta'}
              </button>
            </div>
            {saleStatus && (
              <p
                className={`form-message ${saleStatus.type === 'err' ? 'err' : 'ok'}`}
                role={saleStatus.type === 'err' ? 'alert' : 'status'}
              >
                {saleStatus.text}
              </p>
            )}
          </form>
        </section>
        {canImport && <section
          id="sales-panel-manual"
          className="panel data-card historical-manual-card"
          role="tabpanel"
          aria-labelledby="sales-tab-manual"
          hidden={entryMode !== 'manual'}
        >
          <div className="step-heading"><span>02</span><div><p className="panel-kicker">DESDE TU LIBRETA</p><h2>Capturar ticket histórico</h2></div></div>
          <p className="panel-description">Registra varios productos vendidos en una misma fecha. Esta captura no modifica las existencias actuales.</p>
          <form className="historical-form" onSubmit={handleHistoricalSale}>
            <label className="form-field historical-date">Fecha de la venta
              <input type="date" max={fechaLocalISO()} value={historicalDate} required
                onChange={(event) => { historicalKey.current = null; setHistoricalDate(event.target.value) }} />
            </label>
            <div className="historical-lines">
              {historicalLines.map((line, index) => <div className="historical-line" key={index}>
                <label className="sale-line-product">Producto
                  <ProductPicker
                    products={products}
                    value={line.producto_id}
                    onChange={(productoId) => updateHistoricalLine(index, 'producto_id', productoId)}
                    disabledIds={historicalLines
                      .filter((_, position) => position !== index)
                      .map((other) => other.producto_id)
                      .filter(Boolean)}
                    ariaLabel={`Producto de la línea ${index + 1}`}
                    required
                  />
                </label>
                <div className="historical-line-fields">
                  <label className="sale-line-field">Cantidad
                    <input aria-label={`Cantidad de la línea ${index + 1}`} type="number" min="1" step="1" value={line.cantidad} required
                      onChange={(event) => updateHistoricalLine(index, 'cantidad', event.target.value)} />
                  </label>
                  <label className="sale-line-field">Precio histórico
                    <input aria-label={`Precio histórico de la línea ${index + 1}`} type="number" min="0" step="0.01" value={line.precio_unitario} required
                      onChange={(event) => updateHistoricalLine(index, 'precio_unitario', event.target.value)} />
                  </label>
                  <button className="btn-danger-ghost sale-line-remove" type="button" aria-label={`Quitar línea ${index + 1}`}
                    disabled={historicalLines.length === 1} onClick={() => removeHistoricalLine(index)}>Quitar</button>
                </div>
              </div>)}
            </div>
            <button className="btn-secondary add-line-button" type="button"
              disabled={historicalLines.length >= products.length} onClick={addHistoricalLine}>Agregar otro producto</button>
            <div className="sale-checkout-row">
              <div className="historical-summary">
                <span>{historicalLines.length} {historicalLines.length === 1 ? 'producto' : 'productos'}</span>
                <strong>Total histórico: ${historicalLines.reduce((sum, line) => sum + Number(line.cantidad || 0) * Number(line.precio_unitario || 0), 0).toLocaleString('es-MX', { minimumFractionDigits: 2 })}</strong>
              </div>
              <button className="btn-primary sale-submit" type="submit" disabled={registeringHistory || products.length === 0}>
                {registeringHistory ? 'Guardando...' : 'Guardar ticket histórico'}
              </button>
            </div>
            {historicalStatus && (
              <p
                className={`form-message ${historicalStatus.type === 'err' ? 'err' : 'ok'}`}
                role={historicalStatus.type === 'err' ? 'alert' : 'status'}
              >
                {historicalStatus.text}
              </p>
            )}
          </form>
        </section>}
        {canImport && <section
          id="sales-panel-file"
          className="panel data-card import-card"
          role="tabpanel"
          aria-labelledby="sales-tab-file"
          hidden={entryMode !== 'file'}
        >
          <div className="step-heading"><span>02</span><div><p className="panel-kicker">DATOS HISTÓRICOS</p><h2>Importar archivo</h2></div></div>
          <p className="panel-description">Alimenta el análisis sin modificar las existencias actuales.</p>
          <div className="import-requirements">
            <strong>Formato obligatorio</strong>
            <code>fecha, producto, cantidad, precio_unitario</code>
            <ul>
              <li>CSV o XLSX de hasta 10 MB.</li>
              <li>Fecha válida, cantidad entera positiva y precio igual o mayor que cero.</li>
              <li>El producto debe coincidir exactamente con un nombre del catálogo.</li>
            </ul>
            <button className="btn-ghost" type="button" onClick={downloadTemplate}>Descargar plantilla CSV</button>
          </div>
          <div className="upload-zone">
            <span className="upload-icon" aria-hidden="true">⇧</span>
            <strong>{selectedFile?.name || 'Selecciona tu archivo de ventas'}</strong>
            <small id="historical-file-help">Primero se valida; nada se guarda hasta que confirmes</small>
            <button
              type="button"
              className="btn-secondary"
              aria-describedby="historical-file-help"
              disabled={validating || uploading}
              onClick={() => fileInput.current?.click()}
            >
              {validating ? 'Validando archivo...' : 'Elegir archivo histórico (CSV o XLSX)'}
            </button>
            <input
              ref={fileInput}
              type="file"
              accept=".xlsx,.csv"
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
              onChange={(e) => selectFile(e.target.files?.[0])}
              disabled={validating || uploading}
            />
            {importPreview && <div className="import-preview" role="status">
              <strong>{importPreview.filas_reconocidas} de {importPreview.filas_validas} {importPreview.filas_validas === 1 ? 'fila lista' : 'filas listas'}</strong>
              {importPreview.filas_omitidas > 0 && <p className="import-warning">
                {importPreview.filas_omitidas === 1 ? 'Se omitirá 1 fila' : `Se omitirán ${importPreview.filas_omitidas} filas`}. Productos no reconocidos: {importPreview.productos_no_reconocidos.join(', ')}.
              </p>}
              <div className="preview-table" aria-label="Vista previa del archivo">
                {importPreview.muestra.map((row) => <div className={!row.producto_reconocido ? 'is-invalid' : ''} key={row.fila}>
                  <span>Fila {row.fila}</span><strong>{row.producto}</strong>
                  <span>{row.cantidad} × ${Number(row.precio_unitario).toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
                </div>)}
              </div>
              <button className="btn-primary" type="button" disabled={uploading || importPreview.filas_reconocidas === 0} onClick={confirmUpload}>
                {uploading ? 'Importando...' : `Confirmar ${importPreview.filas_reconocidas} ${importPreview.filas_reconocidas === 1 ? 'fila' : 'filas'}`}
              </button>
            </div>}
            {uploadStatus && (
              <small
                role={uploadStatus.type === 'err' ? 'alert' : 'status'}
                className={`upload-status ${uploadStatus.type === 'err' ? 'err' : 'ok'}`}
              >
                {uploadStatus.text}
              </small>
            )}
          </div>
        </section>}
      </div>
        </div>

        <aside className="sales-history-column">
      {dataSource === 'loading' && (
        <div className="notice notice-info" role="status">
          <span className="status-pulse" />
          <span>Cargando historial de ventas...</span>
        </div>
      )}

      {ventas.length > 0 && (
        <div className="workspace-table ventas-table" aria-busy={dataSource === 'loading'}>
          <div className="table-header">
            <div>
              <p className="panel-kicker">VENTAS REGISTRADAS</p>
              <h2>Historial reciente</h2>
              <p className="panel-description">Cada ID es un ticket. En archivos históricos, las filas de una misma fecha se agrupan en un ticket.</p>
            </div>
            <div className="table-actions">
              <button className="btn-secondary" type="button" onClick={exportarVentasCsv}>Exportar CSV</button>
              <button className="btn-secondary" type="button" onClick={imprimirReporte}>Imprimir / PDF</button>
            </div>
          </div>
          <div className="ventas-header">
            <span>TICKET</span>
            <span>FECHA</span>
            <span>CONTENIDO</span>
            <span className="text-right">TOTAL</span>
          </div>
          {ventas.map((venta) => (
            <div className="sale-history-item" key={venta.id}>
              <button className={`ventas-row${venta.estado === 'anulada' ? ' is-annulled' : ''}`} type="button" aria-expanded={expandedSaleId === venta.id} onClick={() => toggleSale(venta.id)}>
                <span className="sale-ticket-id">
                  <code>#{venta.id}</code>
                  {venta.estado === 'anulada' && <small>Anulada</small>}
                </span>
                <span>{new Date(venta.fecha).toLocaleDateString('es-MX', { year: 'numeric', month: 'short', day: 'numeric' })}</span>
                <span>{expandedSaleId === venta.id ? 'Ocultar productos' : 'Ver productos'}</span>
                <strong>${Number(venta.total).toLocaleString('es-MX', { minimumFractionDigits: 2 })}</strong>
              </button>
              {expandedSaleId === venta.id && <div className="sale-detail" role="region" aria-label={`Contenido del ticket ${venta.id}`}>
                {venta.estado === 'anulada' && (
                  <p className="inline-error" role="status">
                    Venta anulada{venta.motivo_anulacion ? `: ${venta.motivo_anulacion}` : ''}
                  </p>
                )}
                {canImport && venta.estado !== 'anulada' && venta.tipo_venta !== 'historica' && (
                  <div className="sale-void-action">
                    <button className="btn-danger" type="button" onClick={() => abrirAnulacion(venta)}>
                      Anular venta
                    </button>
                  </div>
                )}
                {loadingDetail === venta.id && <p role="status">Cargando productos...</p>}
                {detailError && !saleDetails[venta.id] && <p className="inline-error" role="alert">{detailError}</p>}
                {saleDetails[venta.id]?.detalles.map((line, index) => <div key={`${line.producto_id}-${index}`}>
                  <span><strong>{productName(line.producto_id)}</strong><small>Producto #{line.producto_id}</small></span>
                  <span>{line.cantidad} × ${Number(line.precio_unitario_venta).toLocaleString('es-MX', { minimumFractionDigits: 2 })}</span>
                  <strong>${(Number(line.cantidad) * Number(line.precio_unitario_venta)).toLocaleString('es-MX', { minimumFractionDigits: 2 })}</strong>
                </div>)}
              </div>}
            </div>
          ))}
          <nav className="ventas-footer" aria-label="Paginación del historial de ventas">
            <button
              className="btn-secondary"
              type="button"
              disabled={salesOffset === 0 || dataSource === 'loading'}
              onClick={() => irAPaginaVentas(Math.max(0, salesOffset - SALES_PAGE_SIZE))}
            >
              Anterior
            </button>
            <span aria-live="polite">Página {Math.floor(salesOffset / SALES_PAGE_SIZE) + 1}</span>
            <button
              className="btn-secondary"
              type="button"
              disabled={!hasNextSalesPage || dataSource === 'loading'}
              onClick={() => irAPaginaVentas(salesOffset + SALES_PAGE_SIZE)}
            >
              Siguiente
            </button>
          </nav>
        </div>
      )}
        </aside>
      </div>

      {ventaAAnular && (
        <Modal
          title={`Anular venta #${ventaAAnular.id}`}
          onClose={() => !anulando && setVentaAAnular(null)}
        >
          <form onSubmit={confirmarAnulacion}>
            <p className="panel-description">
              Esta acción revertirá el stock descontado de los productos de la venta #{ventaAAnular.id}.
            </p>
            <label className="field-label" htmlFor="motivo-anulacion-input">
              Motivo de anulación
            </label>
            <input
              id="motivo-anulacion-input"
              className="field-input"
              type="text"
              value={motivoAnulacion}
              onChange={(e) => setMotivoAnulacion(e.target.value)}
              placeholder="Ej. Error de captura o devolución en caja"
              required
              disabled={anulando}
            />
            {anulacionError && <p className="inline-error" role="alert">{anulacionError}</p>}
            <div className="modal-actions">
              <button className="btn-ghost" type="button" disabled={anulando} onClick={() => setVentaAAnular(null)}>
                Cancelar
              </button>
              <button className="btn-danger" type="submit" disabled={anulando}>
                {anulando ? 'Anulando...' : 'Confirmar anulación'}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
