import { useCallback, useEffect, useState } from 'react'
import { agregarMembresia, cambiarRol, crearIntegrante, listarAuditoria, listarIntegrantes, quitarIntegrante } from '../../routes/api'

const roleDescriptions = {
  usuario: 'Consulta el negocio y registra ventas actuales. No cambia precios ni anula ventas.',
  administrador: 'Gestiona catálogo, inventario, anulaciones, calendario e integrantes de este negocio.',
  superadministrador: 'Además de lo anterior, gestiona la plataforma, las invitaciones y las suscripciones.',
}

const roleGuides = {
  usuario: {
    label: 'Usuario',
    summary: 'Consulta la información y registra ventas del día.',
    can: [
      'Consultar catálogo, ventas y predicciones',
      'Registrar ventas actuales',
    ],
    cannot: [
      'Cambiar precios o datos de productos',
      'Anular ventas',
      'Administrar integrantes, calendario o accesos',
    ],
  },
  administrador: {
    label: 'Administrador',
    summary: 'Gestiona la operación completa del negocio.',
    can: [
      'Administrar catálogo e inventario',
      'Registrar ventas históricas',
      'Anular ventas con motivo',
      'Gestionar integrantes y calendario',
    ],
    cannot: [
      'Asignar el perfil superadministrador',
      'Administrar la suscripción de la plataforma',
    ],
  },
  superadministrador: {
    label: 'Superadministrador',
    summary: 'Administra la plataforma y todos sus negocios.',
    can: [
      'Todo lo que hace un administrador',
      'Gestionar invitaciones y negocios',
      'Administrar suscripciones',
    ],
    cannot: [],
  },
}

export default function PreferencesPage({ negocioId, actorRol, usuarioId }) {
  const [users, setUsers] = useState([])
  const [audit, setAudit] = useState([])
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [role, setRole] = useState('usuario')
  const [existing, setExisting] = useState(false)
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)

  const refresh = useCallback(async () => {
    try {
      const [integrantes, eventos] = await Promise.all([
        listarIntegrantes(negocioId),
        listarAuditoria(negocioId, 100, 0),
      ])
      setUsers(integrantes)
      setAudit(eventos)
      setError('')
    } catch (err) {
      setUsers([])
      setAudit([])
      setError(err.message)
    } finally {
      setLoading(false)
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

  const visibleRoles = actorRol === 'superadministrador'
    ? ['usuario', 'administrador', 'superadministrador']
    : ['usuario', 'administrador']

  return (
    <div className="page-content workspace-page">
      <section className="workspace-hero">
        <div>
          <p className="eyebrow">ADMINISTRACIÓN</p>
          <h1>Integrantes</h1>
          <p className="subtitle">Cada acceso requiere una membresía explícita en este negocio.</p>
        </div>
        <span className="status-chip info"><i /><span>{users.length} con acceso</span></span>
      </section>
      {error && <p className="notice notice-danger" role="alert">{error}</p>}
      {message && <p className="notice notice-success" role="status">{message}</p>}
      <section className="panel member-panel">
        <div className="table-header">
          <div><p className="panel-kicker">ACCESO</p><h2>Personas con acceso</h2></div>
          <span>Los cambios se aplican a este negocio</span>
        </div>
        {loading && <p className="empty-state" role="status">Cargando integrantes...</p>}
        {users.map((user) => (
          <div className="member-row" key={user.usuario_id}>
            <span className="user-avatar">{user.username.slice(0, 2).toUpperCase()}</span>
            <div><strong>{user.username}</strong><small>{user.usuario_id === usuarioId ? 'Tu cuenta' : `Usuario #${user.usuario_id}`}</small></div>
            {user.usuario_id === usuarioId || (user.rol === 'superadministrador' && actorRol !== 'superadministrador')
              ? <span className="role-badge">{user.rol}</span>
              : <div className="member-role-field">
                  <select className="role-select" aria-label={`Perfil de ${user.username}`} value={user.rol} disabled={busy}
                    onChange={(event) => updateRole(user.usuario_id, event.target.value)}>
                    <option value="usuario">Usuario</option>
                    <option value="administrador">Administrador</option>
                    {actorRol === 'superadministrador' && <option value="superadministrador">Superadministrador</option>}
                  </select>
                  <small className="role-help">{roleDescriptions[user.rol]}</small>
                </div>}
            {user.usuario_id !== usuarioId && (user.rol !== 'superadministrador' || actorRol === 'superadministrador') &&
              <button className="btn-danger-ghost" type="button" disabled={busy} onClick={() => remove(user.usuario_id, user.username)}>
                Retirar
              </button>}
          </div>
        ))}
      </section>
      <section className="panel role-guide" aria-labelledby="role-guide-title">
        <div>
          <p className="panel-kicker">PERFILES</p>
          <h2 id="role-guide-title">Qué puede hacer cada perfil</h2>
          <p className="panel-description">Asigna el perfil con el menor acceso necesario para cada persona.</p>
        </div>
        <div className="role-guide-grid">
          {visibleRoles.map((roleKey) => {
            const guide = roleKey === 'administrador' && actorRol !== 'superadministrador'
              ? { ...roleGuides.administrador, cannot: [] }
              : roleGuides[roleKey]
            return (
              <article className={`role-guide-card is-${roleKey}`} key={roleKey}>
                <h3>{guide.label}</h3>
                <p>{guide.summary}</p>
                <span className="role-list-label">Puede</span>
                <ul className="role-can">
                  {guide.can.map((item) => <li key={item}>{item}</li>)}
                </ul>
                {guide.cannot.length > 0 && (
                  <>
                    <span className="role-list-label">No puede</span>
                    <ul className="role-cannot">
                      {guide.cannot.map((item) => <li key={item}>{item}</li>)}
                    </ul>
                  </>
                )}
              </article>
            )
          })}
        </div>
      </section>
      <div className="admin-grid">
        <form className="panel admin-form" onSubmit={submit}>
          <div>
            <p className="panel-kicker">NUEVO ACCESO</p>
            <h2>Agregar integrante</h2>
            <p className="panel-description">Crea una cuenta o vincula una ya existente.</p>
          </div>
          <label className="toggle-field"><input type="checkbox" checked={existing} onChange={(event) => setExisting(event.target.checked)} /> Vincular una cuenta existente</label>
          <label className="form-field">Usuario
            <input value={username} autoComplete="off" minLength={3} maxLength={80} required
              onChange={(event) => setUsername(event.target.value)} placeholder="nombre.usuario" />
          </label>
          {!existing && <label className="form-field">Contraseña inicial
            <input type="password" value={password} autoComplete="new-password" minLength={12} required
              onChange={(event) => setPassword(event.target.value)} placeholder="Mínimo 12 caracteres" />
          </label>}
          <label className="form-field">Perfil
            <select value={role} onChange={(event) => setRole(event.target.value)}>
              <option value="usuario">Usuario</option>
              <option value="administrador">Administrador</option>
              {actorRol === 'superadministrador' && <option value="superadministrador">Superadministrador</option>}
            </select>
            <small className="role-help">{roleDescriptions[role]}</small>
          </label>
          <button type="submit" className="btn-primary" disabled={busy}>{busy ? 'Guardando...' : 'Agregar integrante'}</button>
        </form>
        <section className="panel audit-panel">
          <div>
            <p className="panel-kicker">SEGURIDAD</p>
            <h2>Actividad administrativa</h2>
            <p className="panel-description">Últimos cambios de acceso y permisos.</p>
          </div>
          <div className="audit-list">
            {audit.length === 0
              ? <p className="empty-state">Todavía no hay eventos administrativos.</p>
              : audit.slice(0, 8).map((event) => (
                <article className="audit-item" key={event.evento_id}>
                  <span className="audit-dot" />
                  <div><strong>{event.accion}</strong><small>{event.recurso}{event.recurso_id ? ` #${event.recurso_id}` : ''} · Usuario #{event.usuario_id ?? 'sistema'}</small></div>
                  <time>{new Date(event.fecha_hora).toLocaleDateString('es-MX', { day: '2-digit', month: 'short' })}</time>
                </article>
              ))}
          </div>
        </section>
      </div>
    </div>
  )
}
