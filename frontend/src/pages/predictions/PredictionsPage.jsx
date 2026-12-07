import { useEffect, useState } from 'react'
import {
  consultarEntrenamiento, entrenarConDatosGuardados, listarProductos,
  normalizarProducto, obtenerPrediccion, ultimoEntrenamiento,
} from '../../routes/api'
import { descargarCsv, imprimirReporte } from '../../utils/exportReport'

const jobLabels = {
  pendiente: 'En espera',
  ejecutando: 'Entrenando',
  completado: 'Disponible',
  fallido: 'Fallido',
}

export default function PredictionsPage({ negocioId, canTrain }) {
  const [products, setProducts] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [days, setDays] = useState('15')
  const [horizonUnit, setHorizonUnit] = useState('operativo')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [predicting, setPredicting] = useState(false)
  const [job, setJob] = useState(null)
  const [jobError, setJobError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    let cancelled = false
    listarProductos(negocioId)
      .then((data) => {
        if (cancelled) return
        setProducts(data.map(normalizarProducto))
        setError('')
      })
      .catch((err) => {
        if (cancelled) return
        setProducts([])
        setError(err.message)
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [negocioId])

  useEffect(() => {
    if (!canTrain) return
    let cancelled = false
    ultimoEntrenamiento(negocioId)
      .then((latest) => { if (!cancelled) setJob(latest) })
      .catch((err) => { if (!cancelled) setJobError(err.message) })
    return () => { cancelled = true }
  }, [negocioId, canTrain])

  useEffect(() => {
    if (!job || !['pendiente', 'ejecutando'].includes(job.estado)) return
    let cancelled = false
    const interval = setInterval(() => {
      consultarEntrenamiento(job.trabajo_id)
        .then((updated) => { if (!cancelled) { setJob(updated); setJobError('') } })
        .catch((err) => { if (!cancelled) setJobError(err.message) })
    }, 3000)
    return () => { cancelled = true; clearInterval(interval) }
  }, [job])

  const enqueueTraining = async () => {
    setSubmitting(true)
    setJobError('')
    try {
      setJob(await entrenarConDatosGuardados(negocioId))
    } catch (err) {
      setJobError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  const productId = selectedId || String(products[0]?.backendId || '')
  const selectedProduct = products.find((product) => String(product.backendId) === String(productId))
  const jobState = job?.estado || 'sin_entrenamiento'
  const isTraining = ['pendiente', 'ejecutando'].includes(jobState)
  const predict = async (event) => {
    event.preventDefault()
    setError('')
    setResult(null)
    setPredicting(true)
    try {
      setResult(await obtenerPrediccion(negocioId, {
        producto_id: productId,
        horizonte_dias: days,
        unidad_horizonte: horizonUnit,
      }))
    } catch (err) {
      setError(err.message)
    } finally {
      setPredicting(false)
    }
  }

  return (
    <div className="page-content workspace-page">
      <section className="workspace-hero">
        <div>
          <p className="eyebrow">ANÁLISIS DE DEMANDA</p>
          <h1>Predicciones</h1>
          <p className="subtitle">Estima la demanda futura con los datos históricos del negocio.</p>
        </div>
        <span className={`status-chip ${jobState === 'completado' ? 'ok' : jobState === 'fallido' ? 'danger' : isTraining ? 'wait' : 'info'}`}>
          <i /><span>{jobLabels[jobState] || 'Modelo experimental'}</span>
        </span>
      </section>
      <div className="notice notice-neutral prediction-disclaimer">
        <strong>Estimación, no recomendación.</strong> El resultado representa demanda para el negocio completo; no es una orden de compra ni contempla almacenes.
      </div>
      {canTrain && (
        <section className="panel model-status-card">
          <div className={`model-status-icon ${isTraining ? 'is-running' : ''}`}>⌁</div>
          <div className="model-status-copy">
            <p className="panel-kicker">ESTADO DEL MODELO</p>
            <h2>{job ? jobLabels[job.estado] || job.estado : 'Sin entrenamiento registrado'}</h2>
            <p>{job
              ? `Trabajo #${job.trabajo_id}${job.solicitado_en ? ` · solicitado ${new Date(job.solicitado_en).toLocaleString('es-MX')}` : ''}.`
              : 'Entrena el modelo en segundo plano usando las ventas registradas.'}</p>
            {job?.error && <p className="inline-error" role="alert">{job.error}</p>}
            {jobError && <p className="inline-error" role="alert">{jobError}</p>}
          </div>
          <button className="refresh-button" type="button" onClick={enqueueTraining}
            disabled={submitting || isTraining}>
            {submitting ? 'Preparando...' : isTraining ? 'Entrenamiento en curso' : 'Entrenar modelo'}
          </button>
        </section>
      )}
      {loading && <div className="notice notice-info" role="status">Cargando catálogo...</div>}
      {error && <p className="notice notice-danger" role="alert">{error}</p>}
      {!loading && products.length > 0 && (
        <section className="prediction-workspace">
          <form className="panel prediction-form" onSubmit={predict}>
            <div>
              <p className="panel-kicker">CONSULTA</p>
              <h2>Configura la estimación</h2>
              <p className="panel-description">Selecciona un producto y el período que quieres analizar.</p>
            </div>
            <label className="form-field">
              <span>Producto</span>
              <select value={productId} onChange={(event) => { setSelectedId(event.target.value); setResult(null) }}>
                {products.map((product) => (
                  <option key={product.id} value={product.backendId}>{product.name}</option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Horizonte de análisis</span>
              <select value={days} onChange={(event) => { setDays(event.target.value); setResult(null) }}>
                <option value="15">Próximos 15 días</option><option value="30">Próximos 30 días</option>
              </select>
            </label>
            <label className="form-field">
              <span>Unidad del horizonte</span>
              <select value={horizonUnit} onChange={(event) => { setHorizonUnit(event.target.value); setResult(null) }}>
                <option value="operativo">Días operativos registrados</option>
                <option value="calendario">Días calendario</option>
              </select>
            </label>
            {horizonUnit === 'operativo' && (
              <p className="panel-description">
                Requiere suficientes fechas futuras abiertas o de horario reducido en el calendario operativo.
              </p>
            )}
            <button className="refresh-button" type="submit" disabled={predicting}>
              {predicting ? 'Calculando estimación...' : 'Calcular predicción'}
            </button>
          </form>
          <section className={`panel prediction-result ${result ? 'has-result' : ''}`} aria-live="polite">
            <p className="panel-kicker">RESULTADO</p>
            {result?.confianza === 'sin_datos' ? <>
              <div className="empty-visual">□</div>
              <h2>Datos insuficientes</h2>
              <p>
                Revisa el historial, la cobertura confirmada y las fechas futuras del calendario operativo.
              </p>
            </> : result ? <>
              <span className="result-product">{selectedProduct?.name || 'Producto seleccionado'}</span>
              <strong className="result-quantity">{result.cantidad_estimada}</strong>
              <span className="result-unit">
                unidades estimadas en {result.horizonte_dias} días {result.unidad_horizonte === 'operativo' ? 'operativos' : 'calendario'}
              </span>
              <dl className="result-details">
                <div><dt>Confianza</dt><dd>{result.confianza}</dd></div>
                <div><dt>Método</dt><dd>{result.metodo_usado}</dd></div>
              </dl>
              <div className="form-actions" style={{ marginTop: '0.75rem' }}>
                <button
                  className="outline-button"
                  type="button"
                  onClick={() => descargarCsv(
                    `prediccion_${negocioId}_${result.producto_id}.csv`,
                    ['Producto', 'Horizonte (días)', 'Unidad', 'Cantidad Estimada', 'Confianza', 'Método'],
                    [[
                      selectedProduct?.name || result.producto_id,
                      result.horizonte_dias,
                      result.unidad_horizonte,
                      result.cantidad_estimada,
                      result.confianza,
                      result.metodo_usado,
                    ]],
                  )}
                >
                  Exportar CSV
                </button>
                <button className="outline-button" type="button" onClick={imprimirReporte}>
                  Imprimir / PDF
                </button>
              </div>
            </> : <>
              <div className="empty-visual">↗</div>
              <h2>Tu estimación aparecerá aquí</h2>
              <p>Calcula una predicción para ver demanda, confianza y método utilizado.</p>
            </>}
          </section>
        </section>
      )}
      {!loading && !error && products.length === 0 && <div className="panel empty-state">
        <div className="empty-visual">□</div>
        <h2>Sin productos para analizar</h2>
        <p>El negocio necesita productos registrados antes de consultar predicciones.</p>
      </div>}
    </div>
  )
}
