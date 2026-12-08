import { useCallback, useEffect, useState } from 'react'
import {
  aplicarCalendarioOperativoLote,
  confirmarCoberturaHistorica,
  guardarFechaOperativa,
  listarCalendarioOperativo,
  listarCoberturaHistorica,
} from '../../routes/api'
import { fechaLocalISO, sumarDias } from '../../utils/fecha'

const DIAS_SEMANA = [
  { valor: 1, etiqueta: 'Lun' },
  { valor: 2, etiqueta: 'Mar' },
  { valor: 3, etiqueta: 'Mié' },
  { valor: 4, etiqueta: 'Jue' },
  { valor: 5, etiqueta: 'Vie' },
  { valor: 6, etiqueta: 'Sáb' },
  { valor: 7, etiqueta: 'Dom' },
]

function hoyLocal() {
  return fechaLocalISO()
}

function configuracionInicial() {
  return Object.fromEntries(DIAS_SEMANA.map((dia) => [dia.valor, 'abierto']))
}

function coverageRange(item) {
  return `${item.fecha_desde} — ${item.fecha_hasta}`
}

export default function OperationalCalendarPage({ negocioId }) {
  const [today] = useState(hoyLocal)
  const [range, setRange] = useState({ fecha_desde: '', fecha_hasta: '' })
  const [appliedRange, setAppliedRange] = useState({ fecha_desde: '', fecha_hasta: '' })
  const [calendarForm, setCalendarForm] = useState(() => ({ fecha: today, estado: 'abierto', minutos_operativos: '' }))
  const [coverageForm, setCoverageForm] = useState({ fecha_desde: '', fecha_hasta: '' })
  const [weekDays, setWeekDays] = useState(configuracionInicial)
  const [batchRange, setBatchRange] = useState(() => ({
    fecha_desde: today,
    fecha_hasta: sumarDias(today, 29),
  }))
  const [calendar, setCalendar] = useState([])
  const [coverage, setCoverage] = useState([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const load = useCallback(async (rango = appliedRange) => {
    setLoading(true)
    try {
      const [calendarData, coverageData] = await Promise.all([
        listarCalendarioOperativo(negocioId, rango.fecha_desde, rango.fecha_hasta),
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
  }, [negocioId, appliedRange])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga asíncrona al cambiar negocio o rango
    load()
  }, [load])

  const toggleDay = (value) => {
    setWeekDays((current) => ({
      ...current,
      [value]: current[value] === 'abierto' ? 'cerrado' : 'abierto',
    }))
    setMessage('')
  }

  const applyQuickRange = (dias) => {
    setBatchRange({
      fecha_desde: today,
      fecha_hasta: sumarDias(today, dias - 1),
    })
    setMessage('')
  }

  const submitWeekly = async (event) => {
    event.preventDefault()
    if (batchRange.fecha_desde > batchRange.fecha_hasta) {
      setError('La fecha inicial no puede ser posterior a la fecha final.')
      return
    }
    setBusy('weekly')
    setError('')
    setMessage('')
    try {
      const resultado = await aplicarCalendarioOperativoLote(negocioId, {
        fecha_desde: batchRange.fecha_desde,
        fecha_hasta: batchRange.fecha_hasta,
        dias: DIAS_SEMANA.map((dia) => ({
          dia_semana: dia.valor,
          estado: weekDays[dia.valor],
        })),
      })
      setRange(batchRange)
      setAppliedRange(batchRange)
      setMessage(
        `Horario semanal aplicado: ${resultado.dias_creados} días creados y ${resultado.dias_actualizados} actualizados.`,
      )
      await load(batchRange)
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy('')
    }
  }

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
      setMessage('Excepción guardada para esa fecha.')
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
      setCoverageForm({ fecha_desde: '', fecha_hasta: '' })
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
          <p className="subtitle">Indica los días en que tu negocio abre o cierra para no confundir días cerrados con días sin ventas.</p>
        </div>
      </section>

      <div className="notice notice-neutral operations-explanation">
        <strong>¿Para qué sirve?</strong> El calendario evita que los días cerrados se interpreten como días sin ventas. Configura primero tu horario habitual y usa la fecha puntual solo para excepciones o festivos.
      </div>

      {error && <p className="notice notice-danger" role="alert">{error}</p>}
      {message && <p className="notice notice-success" role="status">{message}</p>}

      <section className="panel weekly-calendar" aria-labelledby="weekly-calendar-title">
        <div className="weekly-calendar-header">
          <div>
            <p className="panel-kicker">HORARIO HABITUAL</p>
            <h2 id="weekly-calendar-title">Configuración semanal rápida</h2>
            <p className="panel-description">
              Marca qué días abre tu negocio y aplica el horario a los próximos días en un solo paso.
            </p>
          </div>
        </div>

        <form onSubmit={submitWeekly}>
          <div className="weekday-grid" role="group" aria-label="Días de la semana">
            {DIAS_SEMANA.map((dia) => {
              const abierto = weekDays[dia.valor] === 'abierto'
              return (
                <button
                  key={dia.valor}
                  type="button"
                  className={`weekday-toggle ${abierto ? 'is-open' : 'is-closed'}`}
                  aria-pressed={abierto}
                  aria-label={`${dia.etiqueta}: ${abierto ? 'abierto' : 'cerrado'}`}
                  onClick={() => toggleDay(dia.valor)}
                >
                  <span>{dia.etiqueta}</span>
                  <strong>{abierto ? 'Abierto' : 'Cerrado'}</strong>
                </button>
              )
            })}
          </div>

          <div className="weekly-range">
            <div className="quick-range-actions" role="group" aria-label="Rangos rápidos">
              <button className="btn-secondary" type="button" onClick={() => applyQuickRange(30)}>
                Aplicar a próximos 30 días
              </button>
              <button className="btn-secondary" type="button" onClick={() => applyQuickRange(90)}>
                Aplicar a próximos 90 días
              </button>
            </div>
            <label className="form-field">Desde
              <input type="date" required value={batchRange.fecha_desde}
                onChange={(event) => setBatchRange((current) => ({ ...current, fecha_desde: event.target.value }))} />
            </label>
            <label className="form-field">Hasta
              <input type="date" required value={batchRange.fecha_hasta}
                onChange={(event) => setBatchRange((current) => ({ ...current, fecha_hasta: event.target.value }))} />
            </label>
            <button className="btn-primary" type="submit" disabled={busy !== ''}>
              {busy === 'weekly' ? 'Aplicando horario...' : 'Aplicar horario'}
            </button>
          </div>
        </form>
      </section>

      <div className="operations-grid">
        <section className="panel operations-form">
          <div>
            <p className="panel-kicker">EXCEPCIÓN O FESTIVO</p>
            <h2>Guardar fecha puntual</h2>
            <p className="panel-description">Usa esta opción solo para cambiar un día específico del horario habitual.</p>
          </div>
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
            <button className="btn-primary" disabled={busy !== ''}>{busy === 'calendar' ? 'Guardando...' : 'Guardar fecha'}</button>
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
            <button className="btn-primary" disabled={busy !== ''}>{busy === 'coverage' ? 'Confirmando...' : 'Confirmar cobertura'}</button>
          </form>
        </section>
      </div>

      <section className="operations-range panel">
        <div><p className="panel-kicker">CONSULTA</p><h2>Registros del calendario</h2></div>
        <form onSubmit={submitRange}>
          <label className="form-field">Desde<input type="date" value={range.fecha_desde} onChange={(event) => setRange((current) => ({ ...current, fecha_desde: event.target.value }))} /></label>
          <label className="form-field">Hasta<input type="date" value={range.fecha_hasta} onChange={(event) => setRange((current) => ({ ...current, fecha_hasta: event.target.value }))} /></label>
          <button className="btn-secondary" disabled={loading}>Consultar</button>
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
