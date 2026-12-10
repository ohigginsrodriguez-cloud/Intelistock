import { useState } from 'react'
import { actualizarSuscripcionNegocio, obtenerMensajeError } from '../../routes/api'
import { estadoSuscripcion } from './estadoSuscripcion'

export default function SubscriptionAdminCard({
  negocios,
  loading = false,
  error = '',
  onRefresh,
  onUpdated,
}) {
  const [fechas, setFechas] = useState({})
  const [busyKey, setBusyKey] = useState('')
  const [actionError, setActionError] = useState('')
  const [message, setMessage] = useState('')

  const actualizar = async (negocioId, datos, clave) => {
    setBusyKey(clave)
    setActionError('')
    setMessage('')
    try {
      await actualizarSuscripcionNegocio(negocioId, datos)
      setMessage('Suscripción actualizada.')
      await onRefresh?.()
      onUpdated?.()
    } catch (err) {
      setActionError(obtenerMensajeError(err, 'No se pudo actualizar la suscripción.'))
    } finally {
      setBusyKey('')
    }
  }

  return (
    <section className="panel subscription-panel" aria-labelledby="subscription-admin-title">
      <div>
        <p className="panel-kicker">NEGOCIOS</p>
        <h2 id="subscription-admin-title">Negocios y suscripciones</h2>
        <p className="panel-description">
          Ajusta la vigencia y suspende o reactiva un negocio. Suspender no borra sus datos.
        </p>
      </div>

      {(error || actionError) && (
        <p className="form-message err" role="alert">{actionError || error}</p>
      )}
      {message && <p className="form-message ok" role="status">{message}</p>}
      {loading && <p className="empty-state" role="status">Cargando negocios...</p>}

      {!loading && negocios.length === 0 && (
        <p className="empty-state">Todavía no hay negocios registrados en la plataforma.</p>
      )}

      {negocios.length > 0 && (
        <div className="subscription-table">
          <div className="subscription-table-header" aria-hidden="true">
            <span>Negocio</span>
            <span>Estado</span>
            <span>Vigencia / pago</span>
            <span />
          </div>
          {negocios.map((negocio) => {
            const estado = estadoSuscripcion(negocio)
            const suspendido = negocio.estado_suscripcion === 'suspendido'
            return (
              <article className="subscription-row" key={negocio.negocio_id}>
                <div className="subscription-identity">
                  <strong>{negocio.nombre}</strong>
                  <small>
                    {negocio.total_productos} productos · {negocio.total_usuarios} usuarios · {negocio.total_ventas} ventas
                  </small>
                </div>
                <span className={`status-chip ${estado === 'Activo' ? 'ok' : 'danger'}`}>
                  <i /><span>{estado}</span>
                </span>
                <div className="subscription-vigencia">
                  <label>
                    <span>Vence el</span>
                    <input
                      type="date"
                      value={fechas[negocio.negocio_id] ?? negocio.suscripcion_vence_el ?? ''}
                      disabled={busyKey !== ''}
                      onChange={(event) => setFechas((current) => ({
                        ...current,
                        [negocio.negocio_id]: event.target.value,
                      }))}
                    />
                  </label>
                  <button
                    className="btn-secondary btn-compact"
                    type="button"
                    disabled={busyKey !== ''}
                    onClick={() => actualizar(
                      negocio.negocio_id,
                      { suscripcion_vence_el: fechas[negocio.negocio_id] || null },
                      `vigencia-${negocio.negocio_id}`,
                    )}
                  >
                    Guardar
                  </button>
                </div>
                <button
                  className={`${suspendido ? 'btn-primary' : 'btn-danger'} btn-compact`}
                  type="button"
                  disabled={busyKey !== ''}
                  onClick={() => {
                    if (
                      !suspendido
                      && !window.confirm(
                        `¿Suspender el negocio "${negocio.nombre}"? Los datos se conservan y podrás reactivarlo después.`,
                      )
                    ) return
                    actualizar(
                      negocio.negocio_id,
                      { estado_suscripcion: suspendido ? 'activo' : 'suspendido' },
                      `estado-${negocio.negocio_id}`,
                    )
                  }}
                >
                  {suspendido ? 'Activar' : 'Suspender'}
                </button>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
