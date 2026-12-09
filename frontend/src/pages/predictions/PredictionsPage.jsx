import { useEffect, useRef, useState } from 'react'
import {
  consultarEntrenamiento, entrenarConDatosGuardados, estadoHistorico, listarProductos,
  normalizarProducto, obtenerPrediccion, predecirTodos, ultimoEntrenamiento,
} from '../../routes/api'
import { descargarCsv, imprimirReporte } from '../../utils/exportReport'
import { cantidadEntera } from '../../utils/predictions'

const jobLabels = {
  pendiente: 'En espera',
  ejecutando: 'Entrenando',
  completado: 'Disponible',
  fallido: 'Fallido',
}

const resultStatusLabels = {
  ok: 'Con estimación',
  sin_datos: 'Sin datos',
  error: 'Error',
}

function formatearNumero(valor) {
  const numero = Number(valor)
  return Number.isFinite(numero) ? numero.toLocaleString('es-MX') : '—'
}

function confianzaNegocio(confianza) {
  const etiquetas = {
    alta: 'Alta',
    media: 'Media',
    baja: 'Inicial',
    sin_datos: 'Sin datos',
  }
  return etiquetas[confianza] || 'No disponible'
}

function baseCalculoNegocio(metodo) {
  if (metodo === 'fallback_suavizado') return 'Estimación inicial con historial corto'
  if (metodo === 'ninguno' || !metodo) return 'Sin modelo disponible'
  return 'Modelo con historial amplio'
}

function formatearSiNo(valor) {
  if (valor === true) return 'Sí'
  if (valor === false) return 'No'
  return '—'
}

function diagnosticoChip(estado) {
  const entrenamiento = estado?.puede_entrenar
  const operativo = estado?.puede_predecir_operativo
  if (entrenamiento === false && operativo === false) {
    return { cls: 'danger', label: 'Datos por completar' }
  }
  if (entrenamiento === false || operativo === false) {
    return { cls: 'wait', label: 'Revisar datos' }
  }
  if (entrenamiento === true && operativo === true) {
    return { cls: 'ok', label: 'Datos suficientes' }
  }
  return { cls: 'info', label: 'Diagnóstico parcial' }
}

const EmptyStateIcon = () => (
  <svg className="empty-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="currentColor" strokeWidth="1.6" />
    <path d="M8 9h8M8 13h5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
  </svg>
)

const TrendIcon = () => (
  <svg className="empty-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M4 17l5-5 4 3 7-8" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M15 7h5v5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

export default function PredictionsPage({ negocioId, canTrain }) {
  const [products, setProducts] = useState([])
  const [selectedId, setSelectedId] = useState('')
  const [days, setDays] = useState('15')
  const [horizonUnit, setHorizonUnit] = useState('calendario')
  const [result, setResult] = useState(null)
  const [allResult, setAllResult] = useState(null)
  const [error, setError] = useState('')
  const [predictionError, setPredictionError] = useState('')
  const [loading, setLoading] = useState(true)
  const [predicting, setPredicting] = useState(false)
  const [allPredicting, setAllPredicting] = useState(false)
  const [estado, setEstado] = useState(null)
  const [estadoLoading, setEstadoLoading] = useState(true)
  const [estadoError, setEstadoError] = useState('')
  const [estadoReload, setEstadoReload] = useState(0)
  const [job, setJob] = useState(null)
  const [jobError, setJobError] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [showDetails, setShowDetails] = useState(false)
  const autoPredictKey = useRef('')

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
    let cancelled = false
    estadoHistorico(negocioId)
      .then((data) => {
        if (cancelled) return
        setEstado(data)
        setEstadoError('')
      })
      .catch((err) => {
        if (cancelled) return
        setEstado(null)
        setEstadoError(err.message)
      })
      .finally(() => { if (!cancelled) setEstadoLoading(false) })
    return () => { cancelled = true }
  }, [negocioId, estadoReload])

  useEffect(() => {
    if (!canTrain) return
    let cancelled = false
    ultimoEntrenamiento(negocioId)
      .then((latest) => { if (!cancelled) setJob(latest) })
      .catch((err) => { if (!cancelled) setJobError(err.message) })
    return () => { cancelled = true }
  }, [negocioId, canTrain])

  const trabajoId = job?.trabajo_id
  const estadoTrabajo = job?.estado

  useEffect(() => {
    if (!trabajoId || !['pendiente', 'ejecutando'].includes(estadoTrabajo)) return
    let cancelled = false
    const interval = setInterval(() => {
      consultarEntrenamiento(trabajoId)
        .then((updated) => {
          if (cancelled) return
          setJob(updated)
          setJobError('')
          if (updated.estado === 'completado') {
            setEstadoReload((valor) => valor + 1)
          }
        })
        .catch((err) => { if (!cancelled) setJobError(err.message) })
    }, 3000)
    return () => { cancelled = true; clearInterval(interval) }
  }, [trabajoId, estadoTrabajo])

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

  const allMode = selectedId === 'all'
  const productId = allMode ? '' : selectedId || String(products[0]?.backendId || '')
  const selectedProduct = products.find((product) => String(product.backendId) === String(productId))
  const jobState = job?.estado || 'sin_entrenamiento'
  const isTraining = ['pendiente', 'ejecutando'].includes(jobState)

  const motivos = (Array.isArray(estado?.motivos) ? estado.motivos : []).filter(Boolean)
  const chip = diagnosticoChip(estado)
  const allRows = [...(allResult?.resultados || [])].sort(
    (a, b) => (Number(b.cantidad_estimada) || 0) - (Number(a.cantidad_estimada) || 0),
  )

  const clearResults = () => {
    setResult(null)
    setAllResult(null)
    setPredictionError('')
  }

  const retryEstado = () => {
    setEstadoLoading(true)
    setEstadoError('')
    setEstadoReload((value) => value + 1)
  }

  const calcularPrediccion = async ({
    productoId = productId,
    horizonte = days,
    unidad = horizonUnit,
    todos = allMode,
  } = {}) => {
    setPredictionError('')
    if (todos) {
      setResult(null)
      setAllResult(null)
      setAllPredicting(true)
      try {
        setAllResult(await predecirTodos(negocioId, {
          horizonte_dias: horizonte,
          unidad_horizonte: unidad,
        }))
      } catch (err) {
        setPredictionError(err.message)
      } finally {
        setAllPredicting(false)
      }
      return
    }
    setAllResult(null)
    setResult(null)
    setPredicting(true)
    try {
      setResult(await obtenerPrediccion(negocioId, {
        producto_id: productoId,
        horizonte_dias: horizonte,
        unidad_horizonte: unidad,
      }))
    } catch (err) {
      setPredictionError(err.message)
    } finally {
      setPredicting(false)
    }
  }

  const predict = async (event) => {
    event.preventDefault()
    await calcularPrediccion()
  }

  useEffect(() => {
    if (!canTrain || jobState !== 'completado' || allMode || !productId) return
    const key = `${job?.trabajo_id}:${productId}:${days}:${horizonUnit}`
    if (autoPredictKey.current === key) return
    autoPredictKey.current = key
    calcularPrediccion({ todos: false })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- la estimación se refresca solo al cambiar modelo o consulta
  }, [canTrain, jobState, allMode, productId, days, horizonUnit, job?.trabajo_id])

  const exportarTodosCsv = () => {
    descargarCsv(
      `predicciones_todos_${negocioId}.csv`,
      ['Producto', 'Demanda estimada', 'Confianza', 'Base del cálculo', 'Stock actual', 'Estado / motivo'],
      allRows.map((row) => [
        row.nombre || `Producto #${row.producto_id}`,
        row.estado === 'sin_datos' ? '' : cantidadEntera(row.cantidad_estimada),
        confianzaNegocio(row.confianza),
        baseCalculoNegocio(row.metodo_usado),
        row.stock_actual ?? '',
        [resultStatusLabels[row.estado] || row.estado, row.motivo].filter(Boolean).join(': '),
      ]),
    )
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
      {loading && <div className="notice notice-info" role="status">Cargando catálogo...</div>}
      {error && <p className="notice notice-danger" role="alert">{error}</p>}
      {predictionError && <p className="notice notice-danger" role="alert">{predictionError}</p>}
      {!loading && products.length > 0 && (
        <section className={`prediction-workspace ${allMode ? 'is-all' : ''}`}>
          <form className="panel prediction-form" onSubmit={predict}>
            <div>
              <p className="panel-kicker">CONSULTA</p>
              <h2>Configura la estimación</h2>
              <p className="panel-description">
                {allMode
                  ? 'Calcula la demanda de todos los productos del catálogo con un solo clic.'
                  : 'Selecciona un producto y el período que quieres analizar.'}
              </p>
            </div>
            <label className="form-field">
              <span>Producto</span>
              <select value={allMode ? 'all' : productId} onChange={(event) => {
                setSelectedId(event.target.value)
                clearResults()
              }}>
                <option value="all">Todos los productos</option>
                {products.map((product) => (
                  <option key={product.id} value={product.backendId}>{product.name}</option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Horizonte de análisis</span>
              <select value={days} onChange={(event) => { setDays(event.target.value); clearResults() }}>
                <option value="15">Próximos 15 días</option><option value="30">Próximos 30 días</option>
              </select>
            </label>
            <label className="form-field">
              <span>Unidad del horizonte</span>
              <select value={horizonUnit} onChange={(event) => { setHorizonUnit(event.target.value); clearResults() }}>
                <option value="operativo">Días operativos registrados</option>
                <option value="calendario">Días calendario</option>
              </select>
            </label>
            {horizonUnit === 'operativo' && (
              <p className="panel-description">
                Requiere suficientes fechas futuras abiertas o de horario reducido en el calendario operativo.
              </p>
            )}
            <button className="btn-primary" type="submit" disabled={predicting || allPredicting}>
              {allPredicting
                ? 'Calculando todos los productos...'
                : predicting
                  ? 'Calculando estimación...'
                  : allMode ? 'Calcular todos los productos' : 'Calcular predicción'}
            </button>
          </form>
          {!allMode && (
            <section className={`panel prediction-result ${result ? 'has-result' : ''}`} aria-live="polite">
              <p className="panel-kicker">RESULTADO</p>
              {result?.confianza === 'sin_datos' ? <>
                <div className="empty-visual"><EmptyStateIcon /></div>
                <h2>Datos insuficientes</h2>
                {motivos.length > 0 ? <>
                  <p>Para estimar la demanda falta:</p>
                  <ul className="prediction-missing">
                    {motivos.slice(0, 3).map((motivo, index) => <li key={`${index}-${motivo}`}>{motivo}</li>)}
                  </ul>
                </> : <p>Revisa el historial de ventas y el calendario operativo.</p>}
              </> : result ? <>
                <span className="result-product">{selectedProduct?.name || 'Producto seleccionado'}</span>
                <strong className="result-quantity">{cantidadEntera(result.cantidad_estimada)}</strong>
                <span className="result-unit">
                  unidades estimadas en {result.horizonte_dias} días {result.unidad_horizonte === 'operativo' ? 'operativos' : 'calendario'}
                </span>
                <dl className="result-details">
                  <div><dt>Confianza</dt><dd>{confianzaNegocio(result.confianza)}</dd></div>
                  <div><dt>Base del cálculo</dt><dd>{baseCalculoNegocio(result.metodo_usado)}</dd></div>
                </dl>
                <div className="form-actions result-actions">
                  <button
                    className="btn-secondary"
                    type="button"
                    onClick={() => descargarCsv(
                      `prediccion_${negocioId}_${result.producto_id}.csv`,
                      ['Producto', 'Horizonte (días)', 'Unidad', 'Cantidad Estimada', 'Confianza', 'Base del cálculo'],
                      [[
                        selectedProduct?.name || result.producto_id,
                        result.horizonte_dias,
                        result.unidad_horizonte,
                        cantidadEntera(result.cantidad_estimada),
                        confianzaNegocio(result.confianza),
                        baseCalculoNegocio(result.metodo_usado),
                      ]],
                    )}
                  >
                    Exportar CSV
                  </button>
                  <button className="btn-secondary" type="button" onClick={imprimirReporte}>
                    Imprimir / PDF
                  </button>
                </div>
              </> : <>
                <div className="empty-visual"><TrendIcon /></div>
                <h2>Tu estimación aparecerá aquí</h2>
                <p>Calcula una predicción para ver demanda, confianza y método utilizado.</p>
              </>}
            </section>
          )}
        </section>
      )}
      <section className="panel prediction-status-card" aria-labelledby="prediction-status-title">
        <div className="prediction-status-main">
          <div className={`model-status-icon ${isTraining ? 'is-running' : ''}`} aria-hidden="true">⌁</div>
          <div className="model-status-copy">
            <p className="panel-kicker">ESTADO DEL MODELO</p>
            <h2 id="prediction-status-title">
              {job ? jobLabels[job.estado] || job.estado : 'Sin entrenamiento registrado'}
            </h2>
            <p>
              {job
                ? `Trabajo #${job.trabajo_id}${job.solicitado_en ? ` · solicitado ${new Date(job.solicitado_en).toLocaleString('es-MX')}` : ''}.`
                : 'El modelo se actualiza en segundo plano con las ventas registradas.'}
              {estado && ` ${formatearNumero(estado.dias_historial)} días de historial disponibles.`}
            </p>
            {estadoLoading && <p className="panel-description" role="status">Revisando historial y calendario...</p>}
            {estadoError && (
              <p className="inline-error" role="alert">
                No se pudo revisar el diagnóstico: {estadoError}
                <button className="btn-ghost" type="button" onClick={retryEstado}>Reintentar</button>
              </p>
            )}
            {job?.error && <p className="inline-error" role="alert">{job.error}</p>}
            {jobError && <p className="inline-error" role="alert">{jobError}</p>}
          </div>
          <div className="prediction-status-actions">
            {canTrain && (
              <button className="btn-ghost" type="button" onClick={enqueueTraining}
                disabled={submitting || isTraining}>
                {submitting ? 'Preparando...' : isTraining ? 'Actualización en curso' : 'Actualizar modelo'}
              </button>
            )}
            <button className="btn-ghost" type="button" aria-expanded={showDetails}
              aria-controls="prediction-technical-details" onClick={() => setShowDetails((valor) => !valor)}>
              {showDetails ? 'Ocultar detalles técnicos' : 'Ver detalles técnicos'}
            </button>
          </div>
        </div>
        {showDetails && (
          <div className="prediction-technical-details" id="prediction-technical-details">
            <div className="panel-header">
              <div>
                <p className="panel-kicker">DIAGNÓSTICO DE DATOS</p>
                <h3>Preparación para predecir</h3>
                <p className="panel-description">
                  Revisa el historial, la cobertura y el calendario operativo antes de entrenar o consultar.
                </p>
              </div>
              {estado && <span className={`status-chip ${chip.cls}`}><i /><span>{chip.label}</span></span>}
            </div>
            {estado && (
              <>
                <dl className="diagnostic-grid">
                  <div>
                    <dt>Productos activos</dt>
                    <dd>{formatearNumero(estado.productos_activos)}</dd>
                  </div>
                  <div>
                    <dt>Días de historial</dt>
                    <dd>
                      {formatearNumero(estado.dias_historial)}
                      <small>Mínimo {formatearNumero(estado.dias_minimo)} · recomendado {formatearNumero(estado.dias_recomendado)}</small>
                    </dd>
                  </div>
                  <div>
                    <dt>Cobertura confirmada</dt>
                    <dd>{formatearSiNo(estado.cobertura_confirmada)}</dd>
                  </div>
                  <div>
                    <dt>Fechas futuras operativas</dt>
                    <dd>
                      {formatearNumero(estado.fechas_futuras_operativas)}
                      <small>Requeridas: {formatearNumero(estado.fechas_futuras_requeridas)}</small>
                    </dd>
                  </div>
                </dl>
                <div className="diagnostic-statuses">
                  <div className={`diagnostic-status ${estado.puede_entrenar === false ? 'is-blocked' : estado.puede_entrenar === true ? 'is-ready' : ''}`}>
                    <span className="diagnostic-case">Entrenamiento</span>
                    <strong>{estado.puede_entrenar === true ? 'Listo para entrenar' : estado.puede_entrenar === false ? 'Bloqueado para entrenar' : 'Sin información'}</strong>
                    {estado.razon && <p>{estado.razon}</p>}
                  </div>
                  <div className={`diagnostic-status ${estado.puede_predecir_operativo === false ? 'is-blocked' : estado.puede_predecir_operativo === true ? 'is-ready' : ''}`}>
                    <span className="diagnostic-case">Modo operativo</span>
                    <strong>{estado.puede_predecir_operativo === true ? 'Listo para predecir' : estado.puede_predecir_operativo === false ? 'Bloqueado en modo operativo' : 'Sin información'}</strong>
                    {estado.puede_predecir_operativo === false && <p>Revisa los motivos para habilitar el cálculo en días operativos.</p>}
                  </div>
                </div>
                {motivos.length > 0 ? (
                  <div className="diagnostic-motives">
                    <h3>Qué falta para completar el diagnóstico</h3>
                    <ul>
                      {motivos.map((motivo, index) => <li key={`${index}-${motivo}`}>{motivo}</li>)}
                    </ul>
                  </div>
                ) : (estado.puede_entrenar === true && estado.puede_predecir_operativo === true && (
                  <p className="panel-description">El negocio cuenta con datos suficientes para entrenar y predecir en modo operativo.</p>
                ))}
                {estado.advertencia && <p className="notice notice-warn">{estado.advertencia}</p>}
              </>
            )}
          </div>
        )}
      </section>
      {allMode && allPredicting && (
        <div className="notice notice-info" role="status">Calculando demanda de todos los productos...</div>
      )}
      {allMode && allResult && (
        <section className="workspace-table ml-all-results" aria-labelledby="ml-all-title" aria-live="polite" aria-busy={allPredicting}>
          <div className="table-header">
            <div>
              <p className="panel-kicker">DEMANDA ESTIMADA</p>
              <h2 id="ml-all-title">Todos los productos</h2>
              <p className="panel-description">
                {allRows.length} {allRows.length === 1 ? 'producto ordenado' : 'productos ordenados'} de mayor a menor demanda estimada
                {allResult.omitidos ? ` · ${allResult.omitidos} omitidos` : ''}.
              </p>
            </div>
            <div className="table-actions">
              <button className="btn-secondary" type="button" onClick={exportarTodosCsv} disabled={allRows.length === 0}>
                Exportar CSV
              </button>
              <button className="btn-secondary" type="button" onClick={imprimirReporte} disabled={allRows.length === 0}>
                Imprimir / PDF
              </button>
            </div>
          </div>
          {allRows.length === 0 ? (
            <p className="panel-description ml-all-empty" role="status">
              No hay productos para estimar con el horizonte seleccionado.
            </p>
          ) : (
            <div className="ml-results-scroll">
              <table className="ml-results-table">
                <caption>Demanda estimada por producto para el horizonte seleccionado.</caption>
                <thead>
                  <tr>
                    <th scope="col">Producto</th>
                    <th scope="col">Demanda estimada</th>
                    <th scope="col">Confianza</th>
                    <th scope="col">Base del cálculo</th>
                    <th scope="col">Stock actual</th>
                    <th scope="col">Estado / motivo</th>
                  </tr>
                </thead>
                <tbody>
                  {allRows.map((row) => (
                    <tr key={row.producto_id}>
                      <th scope="row">{row.nombre || `Producto #${row.producto_id}`}</th>
                      <td>{row.estado === 'sin_datos' ? '—' : formatearNumero(cantidadEntera(row.cantidad_estimada))}</td>
                      <td>{confianzaNegocio(row.confianza)}</td>
                      <td>{baseCalculoNegocio(row.metodo_usado)}</td>
                      <td>{formatearNumero(row.stock_actual)}</td>
                      <td>
                        <span className={`risk-badge ${row.estado === 'sin_datos' ? 'risk-bajo' : row.estado === 'error' ? 'risk-critico' : 'risk-saludable'}`}>
                          {resultStatusLabels[row.estado] || row.estado || '—'}
                        </span>
                        {row.motivo && <span className="ml-result-motive">{row.motivo}</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
      {!loading && !error && products.length === 0 && <div className="panel empty-state">
        <div className="empty-visual"><EmptyStateIcon /></div>
        <h2>Sin productos para analizar</h2>
        <p>El negocio necesita productos registrados antes de consultar predicciones.</p>
      </div>}
    </div>
  )
}
