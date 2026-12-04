import { useCallback, useEffect, useState } from 'react'
import {
  confirmarCoberturaHistorica,
  guardarFechaOperativa,
  listarCalendarioOperativo,
  listarCoberturaHistorica,
} from '../../routes/api'

const today = new Date().toISOString().slice(0, 10)
const initialCalendarForm = { fecha: today, estado: 'abierto', minutos_operativos: '' }
const initialCoverageForm = { fecha_desde: '', fecha_hasta: '' }

function coverageRange(item) {
  return `${item.fecha_desde} — ${item.fecha_hasta}`
}

export default function OperationalCalendarPage({ negocioId }) {
  const [range, setRange] = useState({ fecha_desde: '', fecha_hasta: '' })
  const [appliedRange, setAppliedRange] = useState({ fecha_desde: '', fecha_hasta: '' })
  const [calendarForm, setCalendarForm] = useState(initialCalendarForm)
  const [coverageForm, setCoverageForm] = useState(initialCoverageForm)
  const [calendar, setCalendar] = useState([])
  const [coverage, setCoverage] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const [calendarData, coverageData] = await Promise.all([
        listarCalendarioOperativo(negocioId, appliedRange.fecha_desde, appliedRange.fecha_hasta),
        listarCoberturaHistorica(negocioId),
      ])
      setCalendar(calendarData)
      setCoverage(coverageData)
      setError('')
    } catch (err) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }, [negocioId, appliedRange.fecha_desde, appliedRange.fecha_hasta])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga asíncrona al cambiar negocio o rango
    load()
  }, [load])

  const submitCalendar = async (event) => {
    event.preventDefault()
    setBusy('calendar')
    setError('')
    setMessage('')
    try {
      const data = {
        fecha: calendarForm.fecha,
        estado: calendarForm.estado,
        ...(calendarForm.minutos_operativos === '' ? {} : { minutos_operativos: Number(calendarForm.minutos_operativos) }),
      }
      await guardarFechaOperativa(negocioId, calendarForm.fecha, data)
      setMessage('Fecha operativa guardada.')
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  const submitCoverage = async (event) => {
    event.preventDefault()
    if (coverageForm.fecha_desde > coverageForm.fecha_hasta) {
      setError('La fecha inicial no puede ser posterior a la fecha final.')
      return
    }
    setBusy('coverage')
    setError('')
    setMessage('')
    try {
      await confirmarCoberturaHistorica(negocioId, coverageForm)
      setCoverageForm(initialCoverageForm)
      setMessage('Cobertura histórica confirmada.')
      await load()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

  const submitRange = (event) => {
    event.preventDefault()
    if (range.fecha_desde && range.fecha_hasta && range.fecha_desde > range.fecha_hasta) {
      setError('La fecha inicial no puede ser posterior a la fecha final.')
      return
    }
    setError('')
    setAppliedRange(range)
  }

  return (
    <div className="page-content workspace-page">
      <section className="workspace-hero">
        <div>
          <p className="eyebrow">ADMINISTRACIÓN OPERATIVA</p>
          <h1>Calendario operativo</h1>
          <p className="subtitle">Registra excepciones operativas y confirma explícitamente los rangos con cobertura histórica.</p>
        </div>
      </section>

      {error && <p className="notice notice-danger" role="alert">{error}</p>}
      {message && <p className="notice notice-success" role="status">{message}</p>}

      <div className="operations-grid">
        <section className="panel operations-form">
          <div><p className="panel-kicker">CALENDARIO</p><h2>Guardar fecha operativa</h2></div>
          <form onSubmit={submitCalendar}>
            <label className="form-field">Fecha
              <input type="date" required value={calendarForm.fecha} onChange={(event) => setCalendarForm((current) => ({ ...current, fecha: event.target.value }))} />
            </label>
            <label className="form-field">Estado
              <select value={calendarForm.estado} onChange={(event) => setCalendarForm((current) => ({ ...current, estado: event.target.value }))}>
                <option value="abierto">Abierto</option><option value="cerrado">Cerrado</option><option value="horario_reducido">Horario reducido</option><option value="sin_dato">Sin dato</option>
              </select>
            </label>
            <label className="form-field">Minutos operativos <span className="field-optional">(opcional)</span>
              <input type="number" min="0" step="1" value={calendarForm.minutos_operativos} onChange={(event) => setCalendarForm((current) => ({ ...current, minutos_operativos: event.target.value }))} />
            </label>
            <button className="refresh-button" disabled={busy !== ''}>{busy === 'calendar' ? 'Guardando...' : 'Guardar fecha'}</button>
          </form>
        </section>

        <section className="panel operations-form">
          <div><p className="panel-kicker">COBERTURA HISTÓRICA</p><h2>Confirmar rango</h2><p className="panel-description">Esta confirmación es explícita y no modifica ventas ni existencias.</p></div>
          <form onSubmit={submitCoverage}>
            <label className="form-field">Desde
              <input type="date" required value={coverageForm.fecha_desde} onChange={(event) => setCoverageForm((current) => ({ ...current, fecha_desde: event.target.value }))} />
            </label>
            <label className="form-field">Hasta
              <input type="date" required value={coverageForm.fecha_hasta} onChange={(event) => setCoverageForm((current) => ({ ...current, fecha_hasta: event.target.value }))} />
            </label>
            <button className="refresh-button" disabled={busy !== ''}>{busy === 'coverage' ? 'Confirmando...' : 'Confirmar cobertura'}</button>
          </form>
        </section>
      </div>

      <section className="operations-range panel">
        <div><p className="panel-kicker">CONSULTA</p><h2>Registros del calendario</h2></div>
        <form onSubmit={submitRange}>
          <label className="form-field">Desde<input type="date" value={range.fecha_desde} onChange={(event) => setRange((current) => ({ ...current, fecha_desde: event.target.value }))} /></label>
          <label className="form-field">Hasta<input type="date" value={range.fecha_hasta} onChange={(event) => setRange((current) => ({ ...current, fecha_hasta: event.target.value }))} /></label>
          <button className="outline-button" disabled={loading}>Consultar</button>
        </form>
      </section>

      <div className="operations-lists">
        <section className="workspace-table">
          <div className="table-header"><div><p className="panel-kicker">CALENDARIO</p><h2>Fechas registradas</h2></div></div>
          {loading ? <p className="empty-state" role="status">Cargando registros...</p> : calendar.length === 0 ? <p className="empty-state">No hay fechas registradas en este rango.</p> : (
            <div className="operations-table"><div className="operations-table-header"><span>Fecha</span><span>Estado</span><span>Minutos</span></div>
              {calendar.map((item) => <div className="operations-table-row" key={item.fecha}><span>{item.fecha}</span><strong>{item.estado.replaceAll('_', ' ')}</strong><span>{item.minutos_operativos ?? '—'}</span></div>)}
            </div>
          )}
        </section>
        <section className="workspace-table">
          <div className="table-header"><div><p className="panel-kicker">COBERTURA</p><h2>Confirmaciones</h2></div></div>
          {loading ? <p className="empty-state" role="status">Cargando confirmaciones...</p> : coverage.length === 0 ? <p className="empty-state">No hay cobertura histórica confirmada.</p> : (
            <ul className="coverage-list">{coverage.map((item, index) => <li key={item.cobertura_historica_id ?? item.id ?? `${item.fecha_desde}-${item.fecha_hasta}-${index}`}><strong>{coverageRange(item)}</strong></li>)}</ul>
          )}
        </section>
      </div>
    </div>
  )
}
