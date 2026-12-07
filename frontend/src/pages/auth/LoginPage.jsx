import { useEffect, useRef, useState } from 'react'
import {
  activarCuentaInvitacion,
  obtenerMensajeError,
  setCsrfToken,
  validarInvitacionRegistro,
} from '../../routes/api'

const INVITE_ERROR = 'La invitación no es válida o ya expiró.'

function leerTokenInvitacion() {
  if (typeof window === 'undefined') return ''
  return new URLSearchParams(window.location.search).get('invite')?.trim() || ''
}

function formatearFecha(valor) {
  if (!valor) return ''
  const fecha = new Date(valor)
  if (Number.isNaN(fecha.getTime())) return ''
  return fecha.toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' })
}

export default function LoginPage({ onLogin, onInviteActivated }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const [showInvite, setShowInvite] = useState(() => Boolean(leerTokenInvitacion()))
  const [invite, setInvite] = useState(() => ({
    token: leerTokenInvitacion(),
    nombre_negocio: '',
    username: '',
    password: '',
    confirmation: '',
  }))
  const [inviteStatus, setInviteStatus] = useState('idle')
  const [inviteError, setInviteError] = useState('')
  const [inviteNotice, setInviteNotice] = useState('')
  const [inviteInfo, setInviteInfo] = useState(null)
  const tokenRef = useRef(null)

  const inviteBusy = inviteStatus !== 'idle'

  useEffect(() => {
    if (showInvite) tokenRef.current?.focus()
  }, [showInvite])

  useEffect(() => {
    const initialToken = leerTokenInvitacion()
    if (!initialToken) return undefined
    let cancelled = false
    // eslint-disable-next-line react-hooks/set-state-in-effect -- validación inicial de la invitación recibida por URL
    setInviteStatus('validating')
    validarInvitacionRegistro(initialToken)
      .then((data) => {
        if (cancelled) return
        if (!data?.valida) {
          setInviteInfo(null)
          setInviteError(INVITE_ERROR)
          return
        }
        setInviteInfo({ token: initialToken, ...data })
        setInvite((current) => ({
          ...current,
          nombre_negocio: current.nombre_negocio || data?.nombre_negocio_sugerido || '',
        }))
        setInviteNotice('Invitación validada. Completa los datos para activar la cuenta.')
      })
      .catch((err) => {
        if (!cancelled) setInviteError(obtenerMensajeError(err, INVITE_ERROR))
      })
      .finally(() => {
        if (!cancelled) setInviteStatus('idle')
      })
    return () => { cancelled = true }
  }, [])

  const submit = async (event) => {
    event.preventDefault()
    setLoading(true)
    setError('')
    try {
      await onLogin(username, password)
    } catch (err) {
      setError(err.message || 'No se pudo iniciar sesión.')
    } finally {
      setLoading(false)
    }
  }

  const updateInvite = (event) => {
    const { name, value } = event.target
    setInvite((current) => ({ ...current, [name]: value }))
    if (name === 'token') {
      setInviteInfo(null)
      setInviteError('')
      setInviteNotice('')
    }
  }

  const validarToken = async (token) => {
    const data = await validarInvitacionRegistro(token)
    if (!data?.valida) throw new Error(INVITE_ERROR)
    setInviteInfo({ token, ...data })
    setInvite((current) => ({
      ...current,
      nombre_negocio: current.nombre_negocio || data?.nombre_negocio_sugerido || '',
    }))
    setInviteNotice('Invitación validada. Completa los datos para activar la cuenta.')
    return data
  }

  const reintentarValidacion = async () => {
    const token = invite.token.trim()
    if (!token) {
      setInviteError('Pega el token de invitación para continuar.')
      tokenRef.current?.focus()
      return
    }
    setInviteError('')
    setInviteNotice('')
    setInviteStatus('validating')
    try {
      await validarToken(token)
    } catch (err) {
      setInviteInfo(null)
      setInviteError(obtenerMensajeError(err, INVITE_ERROR))
    } finally {
      setInviteStatus('idle')
    }
  }

  const submitInvite = async (event) => {
    event.preventDefault()
    setInviteError('')
    setInviteNotice('')

    const token = invite.token.trim()
    const usuario = invite.username.trim()

    if (!token) {
      setInviteError('Pega el token de invitación para continuar.')
      tokenRef.current?.focus()
      return
    }
    if (!usuario) {
      setInviteError('Escribe el usuario que administrará el negocio.')
      return
    }
    if (invite.password.length < 12) {
      setInviteError('La contraseña debe tener al menos 12 caracteres.')
      return
    }
    if (invite.confirmation && invite.confirmation !== invite.password) {
      setInviteError('La contraseña y su confirmación no coinciden.')
      return
    }

    setInviteStatus('validating')
    try {
      let info = inviteInfo
      if (!info || info.token !== token) {
        info = await validarToken(token)
      }
      const nombreNegocio = invite.nombre_negocio.trim() || info?.nombre_negocio_sugerido?.trim() || ''
      if (!nombreNegocio) {
        setInviteError('Escribe el nombre del negocio.')
        return
      }
      setInviteStatus('activating')
      const session = await activarCuentaInvitacion({
        token,
        nombre_negocio: nombreNegocio,
        username: usuario,
        password: invite.password,
      })
      setCsrfToken(session.csrf_token)
      await onInviteActivated(session)
    } catch (err) {
      setInviteError(obtenerMensajeError(err, 'No se pudo activar la cuenta.'))
    } finally {
      setInviteStatus('idle')
    }
  }

  const expira = formatearFecha(inviteInfo?.expira_en)

  return (
    <main className="login-screen">
      <section className="login-shell">
        <div className="login-story">
          <span className="brand-lockup">inteli<em>stock</em></span>
          <div>
            <p className="eyebrow">INVENTARIO CON CONTEXTO</p>
            <h1>Decisiones claras para un inventario en movimiento.</h1>
            <p>Consulta existencias, registra ventas y analiza la demanda de cada negocio desde un solo lugar.</p>
          </div>
          <ul className="login-benefits">
            <li>Datos separados por negocio</li>
            <li>Ventas con actualización de stock</li>
            <li>Predicciones explicadas, no promesas</li>
          </ul>
        </div>
        <form className="login-card" onSubmit={showInvite ? submitInvite : submit} aria-labelledby={showInvite ? 'invite-title' : 'login-title'}>
          {showInvite ? (
            <>
              <div>
                <span className="eyebrow">ALTA POR INVITACIÓN</span>
                <h2 id="invite-title">Activar cuenta</h2>
                <p>Crea el acceso del negocio con la invitación que recibiste.</p>
              </div>

              <label>Token de invitación
                <input ref={tokenRef} name="token" autoComplete="off" spellCheck="false"
                  required value={invite.token} onChange={updateInvite} disabled={inviteBusy}
                  placeholder="Pega aquí el token" />
              </label>

              {inviteInfo && (
                <p className="login-invite-meta" role="note">
                  Invitación válida{expira ? ` · expira el ${expira}` : ''}.
                </p>
              )}

              <label>Nombre del negocio
                <input name="nombre_negocio" autoComplete="organization"
                  required value={invite.nombre_negocio} onChange={updateInvite} disabled={inviteBusy}
                  placeholder="Nombre comercial" />
              </label>

              <label>Usuario
                <input name="username" autoComplete="username"
                  required value={invite.username} onChange={updateInvite} disabled={inviteBusy}
                  placeholder="tu.usuario" />
              </label>

              <label>Contraseña
                <input type="password" name="password" autoComplete="new-password"
                  required minLength="12" value={invite.password} onChange={updateInvite} disabled={inviteBusy}
                  placeholder="Mínimo 12 caracteres" />
              </label>

              <label>Confirmar contraseña <span className="login-optional">(opcional)</span>
                <input type="password" name="confirmation" autoComplete="new-password"
                  minLength="12" value={invite.confirmation} onChange={updateInvite} disabled={inviteBusy}
                  placeholder="Repite la contraseña" />
              </label>

              <div aria-live="assertive">
                {inviteError && <p role="alert" className="login-error">{inviteError}</p>}
              </div>
              <div aria-live="polite">
                {inviteNotice && <p role="status" className="login-notice">{inviteNotice}</p>}
              </div>

              <button className="refresh-button" type="submit" disabled={inviteBusy}>
                {inviteStatus === 'validating' ? 'Validando invitación...'
                  : inviteStatus === 'activating' ? 'Activando cuenta...'
                    : 'Activar cuenta y entrar'}
              </button>

              {inviteError && !inviteInfo && (
                <button type="button" className="login-link-button" onClick={reintentarValidacion} disabled={inviteBusy}>
                  Reintentar validación
                </button>
              )}

              <button type="button" className="login-link-button" disabled={inviteBusy}
                onClick={() => { setShowInvite(false); setInviteError(''); setInviteNotice('') }}>
                Volver al inicio de sesión
              </button>
            </>
          ) : (
            <>
              <div>
                <span className="eyebrow">BIENVENIDO</span>
                <h2 id="login-title">Iniciar sesión</h2>
                <p>Usa la cuenta asignada a tu negocio.</p>
              </div>
              <label>Usuario
                <input autoComplete="username" required value={username} onChange={(e) => setUsername(e.target.value)} placeholder="tu.usuario" />
              </label>
              <label>Contraseña
                <input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••••••" />
              </label>
              {error && <p role="alert" className="login-error">{error}</p>}
              <button className="refresh-button" type="submit" disabled={loading}>
                {loading ? 'Verificando acceso...' : 'Entrar a IntelliStock'}
              </button>
              <button type="button" className="login-link-button"
                onClick={() => { setShowInvite(true); setInviteError(''); setInviteNotice('') }}>
                ¿Tienes una invitación? Activar cuenta
              </button>
              <small className="login-footnote">Tu acceso y permisos dependen del negocio seleccionado.</small>
            </>
          )}
        </form>
      </section>
    </main>
  )
}
