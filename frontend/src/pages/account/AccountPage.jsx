import { useState } from 'react'
import { cambiarContrasena, obtenerMensajeError } from '../../routes/api'
import InvitationCard from './InvitationCard'
import SubscriptionAdminCard from './SubscriptionAdminCard'

const emptyForm = {
  current_password: '',
  new_password: '',
  new_password_confirmation: '',
}

export default function AccountPage({
  username,
  canInvite = false,
  canManageSubscriptions = false,
  onSubscriptionUpdated,
}) {
  const [form, setForm] = useState(emptyForm)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const updateField = (event) => {
    const { name, value } = event.target
    setForm((current) => ({ ...current, [name]: value }))
  }

  const submit = async (event) => {
    event.preventDefault()
    setError('')
    setMessage('')

    if (form.new_password !== form.new_password_confirmation) {
      setError('La nueva contraseña y su confirmación no coinciden.')
      return
    }

    setLoading(true)
    try {
      const result = await cambiarContrasena(form)
      setForm(emptyForm)
      setMessage(result.mensaje || 'Contraseña actualizada correctamente.')
    } catch (err) {
      setError(obtenerMensajeError(err, 'No se pudo actualizar la contraseña.'))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="page-content account-page">
      <section className="workspace-hero">
        <div>
          <p className="eyebrow">SEGURIDAD DE LA CUENTA</p>
          <h1>Mi cuenta</h1>
          <p className="subtitle">Actualiza tu contraseña sin cerrar la sesión actual.</p>
        </div>
        <span className="account-badge">Sesión protegida</span>
      </section>

      <section className="account-layout">
        <div className="panel account-summary">
          <p className="panel-kicker">CUENTA ACTIVA</p>
          <h2>{username}</h2>
          <p className="panel-description">
            Al guardar, se cerrarán las demás sesiones abiertas para proteger tu cuenta.
          </p>
        </div>

        <form className="panel account-form" onSubmit={submit}>
          <div>
            <p className="panel-kicker">CAMBIAR CONTRASEÑA</p>
            <h2>Define una nueva contraseña</h2>
            <p className="panel-description">Debe tener al menos 12 caracteres.</p>
          </div>

          <input className="account-username" tabIndex="-1" aria-hidden="true"
            autoComplete="username" name="username" value={username} readOnly />

          <label className="form-field">Contraseña actual
            <input type="password" name="current_password" autoComplete="current-password"
              required value={form.current_password} onChange={updateField} disabled={loading} />
          </label>
          <label className="form-field">Nueva contraseña
            <input type="password" name="new_password" autoComplete="new-password"
              required minLength="12" value={form.new_password} onChange={updateField} disabled={loading} />
          </label>
          <label className="form-field">Confirmar nueva contraseña
            <input type="password" name="new_password_confirmation" autoComplete="new-password"
              required minLength="12" value={form.new_password_confirmation} onChange={updateField} disabled={loading} />
          </label>

          {error && <p className="form-message err" role="alert">{error}</p>}
          {message && <p className="form-message ok" role="status">{message}</p>}

          <div className="form-actions">
            <button className="btn-primary" type="submit" disabled={loading}>
              {loading ? 'Actualizando...' : 'Actualizar contraseña'}
            </button>
          </div>
        </form>

        {canInvite && <InvitationCard />}
        {canManageSubscriptions && (
          <SubscriptionAdminCard onUpdated={onSubscriptionUpdated} />
        )}
      </section>
    </div>
  )
}
