import { useCallback, useEffect, useState } from 'react'
import {
  actualizarSuscripcionNegocio,
  listarNegociosSuscripcion,
  obtenerMensajeError,
} from '../../routes/api'

function estadoVisible(negocio) {
  if (negocio.estado_suscripcion === 'suspendido') return 'Suspendido'
  if (!negocio.acceso_habilitado) return 'Vencido'
  return 'Activo'
}

export default function SubscriptionAdminCard({ onUpdated }) {
  const [negocios, setNegocios] = useState([])
  const [fechas, setFechas] = useState({})
  const [loading, setLoading] = useState(true)
  const [busyKey, setBusyKey] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const refresh = useCallback(async () => {
    try {
      const data = await listarNegociosSuscripcion()
      setNegocios(data)
      setFechas(Object.fromEntries(
        data.map((negocio) => [negocio.negocio_id, negocio.suscripcion_vence_el || '']),
      ))
      setError('')
    } catch (err) {
      setError(obtenerMensajeError(err, 'No se pudieron cargar los negocios.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga asíncrona del listado de suscripciones
    refresh()
  }, [refresh])

  const actualizar = async (negocioId, datos, clave) => {
    setBusyKey(clave)
    setError('')
    setMessage('')
    try {
      await actualizarSuscripcionNegocio(negocioId, datos)
      setMessage('Suscripción actualizada.')
      await refresh()
      onUpdated?.()
    } catch (err) {
      setError(obtenerMensajeError(err, 'No se pudo actualizar la suscripción.'))
    } finally {
      setBusyKey('')
    }
  }

  return (
    <section className="panel subscription-panel" aria-labelledby="subscription-admin-title">
      <div>
        <p className="panel-kicker">SUPERADMINISTRACIÓN</p>
        <h2 id="subscription-admin-title">Suscripciones de negocios</h2>
        <p className="panel-description">
          Activa o suspende un negocio y define su fecha de vigencia. Suspender no borra sus datos.
        </p>
      </div>

      {error && <p className="form-message err" role="alert">{error}</p>}
      {message && <p className="form-message ok" role="status">{message}</p>}
      {loading && <p className="empty-state" role="status">Cargando negocios...</p>}

      <div className="subscription-list">
        {negocios.map((negocio) => {
          const estado = estadoVisible(negocio)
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
                    value={fechas[negocio.negocio_id] ?? ''}
                    disabled={busyKey !== ''}
                    onChange={(event) => setFechas((current) => ({
                      ...current,
                      [negocio.negocio_id]: event.target.value,
                    }))}
                  />
                </label>
                <button
                  className="btn-secondary"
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
                className={suspendido ? 'btn-primary' : 'btn-danger'}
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
    </section>
  )
}
