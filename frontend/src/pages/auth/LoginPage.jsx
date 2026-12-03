import { useState } from 'react'

export default function LoginPage({ onLogin }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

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
        <form className="login-card" onSubmit={submit}>
          <div>
            <span className="eyebrow">BIENVENIDO</span>
            <h2>Iniciar sesión</h2>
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
          <small className="login-footnote">Tu acceso y permisos dependen del negocio seleccionado.</small>
        </form>
      </section>
    </main>
  )
}
