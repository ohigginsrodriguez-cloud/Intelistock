import { useEffect, useState } from 'react'
import './styles/index.css'
import { cerrarSesion, iniciarSesion, obtenerSesion, setCsrfToken } from './routes/api'
import LoginPage from './pages/auth/LoginPage'
import Sidebar from './components/navigation/Sidebar'
import Topbar from './components/navigation/Topbar'
import DashboardPage from './pages/dashboard/DashboardPage'
import PredictionsPage from './pages/predictions/PredictionsPage'
import HistoricalPage from './pages/historical/HistoricalPage'
import BusinessPage from './pages/business/BusinessPage'
import PreferencesPage from './pages/preferences/PreferencesPage'
import ProductsPage from './pages/products/ProductsPage'
import OperationalCalendarPage from './pages/operations/OperationalCalendarPage'
import AccountPage from './pages/account/AccountPage'
import PlatformAdminPage from './pages/platform/PlatformAdminPage'
import Modal from './components/ui/Modal'
import { suscripcionBloqueada } from './utils/fecha'

function App() {
  const [auth, setAuth] = useState(null)
  const [checkingSession, setCheckingSession] = useState(true)
  const [sessionError, setSessionError] = useState('')
  const [businessId, setBusinessId] = useState(null)
  const [activeView, setActiveView] = useState('Resumen')
  const [query, setQuery] = useState('')
  const [updated, setUpdated] = useState(false)
  const [modal, setModal] = useState(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [theme, setTheme] = useState(() => localStorage.getItem('intelistock-theme') || 'light')

  const loadSession = () => {
    setCheckingSession(true)
    obtenerSesion()
      .then((session) => {
        setCsrfToken(session.csrf_token)
        setAuth(session)
        setSessionError('')
        if (session.negocios.length === 0 && session.es_superadministrador) {
          setActiveView('Plataforma')
        }
      })
      .catch((error) => {
        setAuth(null)
        if (!error.message.includes('Inicia sesión') && !error.message.includes('caducada')) {
          setSessionError(error.message)
        }
      })
      .finally(() => setCheckingSession(false))
  }

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- restauración asíncrona de la sesión
    loadSession()
    const expired = () => { setCsrfToken(null); setAuth(null) }
    window.addEventListener('intelistock:session-expired', expired)
    return () => window.removeEventListener('intelistock:session-expired', expired)
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('intelistock-theme', theme)
  }, [theme])

  useEffect(() => {
    if (!menuOpen) return undefined
    const closeMenu = (event) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('keydown', closeMenu)
    return () => document.removeEventListener('keydown', closeMenu)
  }, [menuOpen])

  const handleLogin = async (username, password) => {
    const session = await iniciarSesion(username, password)
    setCsrfToken(session.csrf_token)
    setAuth(session)
    setSessionError('')
    if (session.negocios.length === 0 && session.es_superadministrador) {
      setActiveView('Plataforma')
    }
  }

  const handleInviteActivated = (session) => {
    setAuth(session)
    setSessionError('')
  }

  const refreshAuth = async () => {
    try {
      const session = await obtenerSesion()
      setCsrfToken(session.csrf_token)
      setAuth(session)
    } catch (error) {
      setSessionError(error.message)
    }
  }

  const handleLogout = async () => {
    try {
      await cerrarSesion()
      setCsrfToken(null)
      setAuth(null)
      setBusinessId(null)
    } catch (error) {
      openModal({ eyebrow: 'Cuenta', title: 'No se pudo cerrar sesión', children: <p>{error.message}</p> })
    }
  }

  const negocioId = auth?.negocios.some((item) => item.negocio_id === businessId)
    ? businessId : auth?.negocios[0]?.negocio_id
  const negocioActual = auth?.negocios.find((item) => item.negocio_id === negocioId)
  const esSuperadministrador = Boolean(auth?.es_superadministrador)

  const handleRefresh = () => {
    setUpdated(true)
    setTimeout(() => setUpdated(false), 2000)
  }

  const navigate = (view) => {
    setActiveView(view)
    setMenuOpen(false)
  }

  const openModal = (content) => {
    setModal(content)
    if (content) setMenuOpen(false)
  }

  const renderView = () => {
    if (activeView === 'Plataforma' && esSuperadministrador) {
      return <PlatformAdminPage onUpdated={refreshAuth} />
    }
    if (!negocioActual) {
      return esSuperadministrador
        ? <PlatformAdminPage onUpdated={refreshAuth} />
        : null
    }
    if (activeView === 'Mi cuenta') {
      return <AccountPage username={auth.usuario.username} />
    }
    if (suscripcionBloqueada(negocioActual)) {
      return (
        <section className="page-content workspace-page">
          <div className="notice notice-danger suspension-notice" role="alert">
            <strong>Suscripción suspendida o vencida.</strong>
            <p>Contacta al administrador para reactivar el acceso. Los datos del negocio se conservan.</p>
          </div>
        </section>
      )
    }
    if (activeView === 'Predicciones') return (
      <PredictionsPage negocioId={negocioId} canTrain={negocioActual?.rol !== 'usuario'} />
    )
    if (activeView === 'Ventas') return <HistoricalPage negocioId={negocioId} canImport={negocioActual?.rol !== 'usuario'} />
    if (activeView === 'Mi negocio') return <BusinessPage negocioId={negocioId} />
    if (activeView === 'Productos' && negocioActual?.rol !== 'usuario') return (
      <ProductsPage negocioId={negocioId} />
    )
    if (activeView === 'Integrantes' && negocioActual?.rol !== 'usuario') return (
      <PreferencesPage negocioId={negocioId} actorRol={negocioActual.rol} usuarioId={auth.usuario.usuario_id} />
    )
    if (activeView === 'Calendario operativo' && negocioActual?.rol !== 'usuario') return (
      <OperationalCalendarPage negocioId={negocioId} />
    )
    return <DashboardPage query={query} onRefresh={handleRefresh} onOpenModal={openModal} updated={updated} negocioId={negocioId} negocio={negocioActual} onNavigate={navigate} />
  }

  if (checkingSession) return <main className="login-screen">Cargando sesión...</main>
  if (sessionError) return (
    <main className="login-screen">
      <p role="alert">{sessionError}</p>
      <button className="btn-primary" onClick={loadSession}>Reintentar</button>
    </main>
  )
  if (!auth) return <LoginPage onLogin={handleLogin} onInviteActivated={handleInviteActivated} />
  if (!negocioActual && !esSuperadministrador) return <main className="login-screen">Esta cuenta no tiene negocios asignados. <button onClick={handleLogout}>Cerrar sesión</button></main>

  return (
    <div className="app-shell">
      <Sidebar activeView={activeView} onNavigate={navigate} open={menuOpen} onClose={() => setMenuOpen(false)} auth={auth} negocio={negocioActual} onBusinessChange={setBusinessId} onLogout={handleLogout} />
      <main className="main-content" key={negocioId ?? 'platform'}>
        <Topbar activeView={activeView} query={query} onQueryChange={setQuery} onOpenModal={openModal} onMenuClick={() => setMenuOpen(true)} menuOpen={menuOpen} auth={auth} negocio={negocioActual}
          theme={theme} onThemeChange={() => setTheme((current) => current === 'dark' ? 'light' : 'dark')} />
        {renderView()}
      </main>
      {modal && <Modal {...modal} onClose={() => openModal(null)} />}
    </div>
  )
}

export default App
