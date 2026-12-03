import { useEffect, useState } from 'react'
import {
  consultarEntrenamiento, entrenarConDatosGuardados, listarProductos,
  normalizarProducto, obtenerPrediccion, ultimoEntrenamiento,
} from '../../routes/api'

export default function PredictionsPage({ negocioId, canTrain }) {
  const [products, setProducts] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [days, setDays] = useState('15')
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
  const predict = async (event) => {
    event.preventDefault()
    setError('')
    setResult(null)
    setPredicting(true)
    try {
      setResult(await obtenerPrediccion(negocioId, { producto_id: productId, horizonte_dias: days }))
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
          <p className="eyebrow">MOTOR DE PREDICCIÓN</p>
          <h1>Predicciones</h1>
          <p className="subtitle">Consulta estimaciones para productos del negocio activo.</p>
        </div>
      </section>
      <div className="notice notice-info">
        Aún no se ha definido la relación sucursal–almacén. Las predicciones se calculan para el negocio completo.
      </div>
      {canTrain && (
        <section className="panel predict-controls">
          <div>
            <h2>Entrenar modelos</h2>
            <p>El entrenamiento se realiza en segundo plano con las ventas registradas.</p>
            {job && <p role="status">Trabajo #{job.trabajo_id}: {job.estado}.
              {job.error && ` ${job.error}`}
            </p>}
            {jobError && <p className="notice notice-danger" role="alert">{jobError}</p>}
          </div>
          <button className="refresh-button" type="button" onClick={enqueueTraining}
            disabled={submitting || ['pendiente', 'ejecutando'].includes(job?.estado)}>
            {submitting ? 'Encolando...' : 'Entrenar'}
          </button>
        </section>
      )}
      {loading && <p>Cargando catálogo...</p>}
      {error && <p className="notice notice-danger" role="alert">{error}</p>}
      {!loading && products.length > 0 && (
        <form className="panel predict-controls" onSubmit={predict}>
          <label className="branch-id-field predict-product">
            <span>PRODUCTO</span>
            <select value={productId} onChange={(event) => { setSelectedId(event.target.value); setResult(null) }}>
              {products.map((product) => (
                <option key={product.id} value={product.backendId}>{product.name}</option>
              ))}
            </select>
          </label>
          <label className="branch-id-field predict-horizon">
            <span>HORIZONTE</span>
            <select value={days} onChange={(event) => { setDays(event.target.value); setResult(null) }}>
              <option value="15">15 días</option><option value="30">30 días</option>
            </select>
          </label>
          <button className="refresh-button align-stretch" type="submit" disabled={predicting}>
            {predicting ? 'Calculando...' : 'Calcular'}
          </button>
        </form>
      )}
      {!loading && !error && products.length === 0 && <p>No hay productos registrados para este negocio.</p>}
      {result && (
        <section className="workspace-cards" aria-live="polite">
          <article className="workspace-card">
            <span>CANTIDAD ESTIMADA EN {result.horizonte_dias} DÍAS</span>
            <strong>{result.cantidad_estimada}</strong>
            <small>Confianza: {result.confianza} · Método: {result.metodo_usado}</small>
          </article>
        </section>
      )}
    </div>
  )
}
