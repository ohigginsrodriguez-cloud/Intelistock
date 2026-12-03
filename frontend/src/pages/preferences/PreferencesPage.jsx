import { useCallback, useEffect, useState } from 'react'
import { agregarMembresia, cambiarRol, crearIntegrante, listarIntegrantes, quitarIntegrante } from '../../routes/api'

export default function PreferencesPage({ negocioId, actorRol, usuarioId }) {
  const [users, setUsers] = useState([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState('usuario')
  const [existing, setExisting] = useState(false)
  const [busy, setBusy] = useState(false)

  const refresh = useCallback(async () => {
    try {
      setUsers(await listarIntegrantes(negocioId))
      setError('')
    } catch (err) {
      setUsers([])
      setError(err.message)
    }
  }, [negocioId])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga asíncrona de integrantes
    refresh()
  }, [refresh])

  const submit = async (event) => {
    event.preventDefault()
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const data = { username, rol: role }
      if (existing) await agregarMembresia(negocioId, data)
      else await crearIntegrante(negocioId, { ...data, password })
      setMessage('Integrante agregado.')
      setUsername('')
      setPassword('')
      await refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const updateRole = async (id, newRole) => {
    setBusy(true)
    setError('')
    try {
      await cambiarRol(negocioId, id, newRole)
      await refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id, name) => {
    if (!window.confirm(`¿Retirar a ${name} de este negocio?`)) return
    setBusy(true)
    setError('')
    try {
      await quitarIntegrante(negocioId, id)
      await refresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="page-content workspace-page">
      <section className="workspace-hero">
        <div>
          <p className="eyebrow">ADMINISTRACIÓN</p>
          <h1>Integrantes</h1>
          <p className="subtitle">Cada acceso requiere una membresía explícita en este negocio.</p>
        </div>
      </section>
      {error && <p className="notice notice-danger" role="alert">{error}</p>}
      {message && <p className="notice notice-info" role="status">{message}</p>}
      <section className="workspace-table">
        <div className="table-header"><h2>Personas con acceso</h2></div>
        {users.map((user) => (
          <div className="workspace-row" key={user.usuario_id}>
            <span className="user-avatar">{user.username.slice(0, 2).toUpperCase()}</span>
            <strong>{user.username}</strong>
            <span>{user.usuario_id === usuarioId ? 'Tu cuenta' : ''}</span>
            {user.usuario_id === usuarioId || (user.rol === 'superadministrador' && actorRol !== 'superadministrador')
              ? <span>{user.rol}</span>
              : <select aria-label={`Perfil de ${user.username}`} value={user.rol} disabled={busy}
                  onChange={(event) => updateRole(user.usuario_id, event.target.value)}>
                  <option value="usuario">Usuario</option>
                  <option value="administrador">Administrador</option>
                  {actorRol === 'superadministrador' && <option value="superadministrador">Superadministrador</option>}
                </select>}
            {user.usuario_id !== usuarioId && (user.rol !== 'superadministrador' || actorRol === 'superadministrador') &&
              <button type="button" disabled={busy} onClick={() => remove(user.usuario_id, user.username)}>
                Retirar
              </button>}
          </div>
        ))}
      </section>
      <form className="panel login-card" onSubmit={submit}>
        <h2>Agregar integrante</h2>
        <label><input type="checkbox" checked={existing} onChange={(event) => setExisting(event.target.checked)} /> Cuenta existente</label>
        <label>Usuario
          <input value={username} autoComplete="off" minLength={3} maxLength={80} required
            onChange={(event) => setUsername(event.target.value)} />
        </label>
        {!existing && <label>Contraseña inicial
          <input type="password" value={password} autoComplete="new-password" minLength={12} required
            onChange={(event) => setPassword(event.target.value)} />
        </label>}
        <label>Perfil
          <select value={role} onChange={(event) => setRole(event.target.value)}>
            <option value="usuario">Usuario</option>
            <option value="administrador">Administrador</option>
            {actorRol === 'superadministrador' && <option value="superadministrador">Superadministrador</option>}
          </select>
        </label>
        <button type="submit" className="refresh-button" disabled={busy}>Agregar</button>
      </form>
    </div>
  )
}
