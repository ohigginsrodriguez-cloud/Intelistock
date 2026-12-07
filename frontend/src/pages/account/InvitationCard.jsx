import { useRef, useState } from 'react'
import { crearInvitacionRegistro, obtenerMensajeError } from '../../routes/api'

function formatearFecha(valor) {
  if (!valor) return ''
  const fecha = new Date(valor)
  if (Number.isNaN(fecha.getTime())) return ''
  return fecha.toLocaleString('es-MX', { dateStyle: 'long', timeStyle: 'short' })
}

function construirEnlace(token) {
  const url = new URL('/', window.location.origin)
  url.searchParams.set('invite', token)
  return url.toString()
}

export default function InvitationCard() {
  const [nombreSugerido, setNombreSugerido] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [invitacion, setInvitacion] = useState(null)
  const [copiaEstado, setCopiaEstado] = useState('idle')
  const enlaceRef = useRef(null)

  const generar = async (event) => {
    event.preventDefault()
    setError('')
    setInvitacion(null)
    setCopiaEstado('idle')
    setLoading(true)
    try {
      const data = await crearInvitacionRegistro({
        nombre_negocio_sugerido: nombreSugerido.trim() || undefined,
      })
      if (!data?.token) throw new Error('La respuesta no incluyó un token de invitación.')
      setInvitacion({
        enlace: construirEnlace(data.token),
        expira: formatearFecha(data.expira_en) || data.expira_en || 'sin fecha definida',
      })
      setNombreSugerido('')
    } catch (err) {
      setError(obtenerMensajeError(err, 'No se pudo generar la invitación.'))
    } finally {
      setLoading(false)
    }
  }

  const copiar = async () => {
    if (!invitacion) return
    setCopiaEstado('idle')
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(invitacion.enlace)
        setCopiaEstado('copied')
        return
      }
      throw new Error('Clipboard no disponible')
    } catch {
      const campo = enlaceRef.current
      if (campo) {
        campo.focus()
        campo.select()
        try {
          if (document.execCommand?.('copy')) {
            setCopiaEstado('copied')
            return
          }
        } catch {
          // La selección manual queda visible como respaldo.
        }
      }
      setCopiaEstado('manual')
    }
  }

  return (
    <section className="panel invitation-panel" aria-labelledby="invitation-title">
      <div>
        <p className="panel-kicker">SUPERADMINISTRACIÓN</p>
        <h2 id="invitation-title">Invitar nuevo negocio</h2>
        <p className="panel-description">
          Genera un enlace de un solo uso para que otra persona cree su negocio y su cuenta de administrador.
        </p>
      </div>

      <form className="invitation-form" onSubmit={generar}>
        <label className="form-field">Nombre del negocio sugerido (opcional)
          <input name="nombre_negocio_sugerido" autoComplete="organization"
            value={nombreSugerido} onChange={(event) => setNombreSugerido(event.target.value)}
            disabled={loading} placeholder="Ej. Abarrotes La Esquina" />
        </label>
        <div className="form-actions">
          <button className="refresh-button" type="submit" disabled={loading}>
            {loading ? 'Generando invitación...' : 'Generar invitación'}
          </button>
        </div>
      </form>

      {error && <p className="form-message err" role="alert">{error}</p>}

      {invitacion && (
        <div className="invitation-result">
          <p className="panel-kicker">ENLACE GENERADO</p>
          <label className="form-field">Enlace de invitación
            <input ref={enlaceRef} readOnly value={invitacion.enlace} aria-label="Enlace de invitación"
              onFocus={(event) => event.target.select()} />
          </label>
          <p className="invitation-expiry">Expira el {invitacion.expira}.</p>
          <div className="form-actions invitation-actions">
            <button type="button" className="refresh-button" onClick={copiar}>Copiar enlace</button>
          </div>
          <div aria-live="polite">
            {copiaEstado === 'copied' && <p className="form-message ok" role="status">Enlace copiado.</p>}
            {copiaEstado === 'manual' && (
              <p className="form-message err" role="status">
                No se pudo copiar automáticamente. El enlace quedó seleccionado para copiarlo manualmente.
              </p>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
