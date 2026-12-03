import Icon from '../ui/Icon'
import { navigation } from '../../data/dashboardData'
import logo from '../../assets/InteliStock.jpeg'

export default function Sidebar({ activeView, onNavigate, open, onClose, auth, negocio, onBusinessChange, onLogout }) {
  return (
    <>
      {open && <div className="sidebar-overlay" onClick={onClose} aria-hidden="true" />}
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="brand">
          <img src={logo} alt="" className="brand-mark" />
          <span>inteli<em>stock</em></span>
        </div>
        <label className="workspace-switcher">
          <span className="workspace-avatar">{negocio.nombre.slice(0, 1).toUpperCase()}</span>
          <span><strong>{negocio.nombre}</strong><small>Negocio activo</small></span>
          <select aria-label="Elegir negocio" value={negocio.negocio_id} onChange={(event) => onBusinessChange(Number(event.target.value))}>
            {auth.negocios.map((item) => <option key={item.negocio_id} value={item.negocio_id}>{item.nombre}</option>)}
          </select>
        </label>
        <nav aria-label="Navegación principal">
          <p className="nav-label">Gestión</p>
          {navigation.map((item) => (
            <button className={`nav-item ${activeView === item.label ? 'active' : ''}`} key={item.label} onClick={() => onNavigate(item.label)}>
              <Icon name={item.icon} />
              <span>{item.label}</span>
              {item.badge && <span className="nav-badge">{item.badge}</span>}
            </button>
          ))}
          <p className="nav-label nav-label-spaced">Configuración</p>
          {negocio.rol !== 'usuario' && <button className={`nav-item ${activeView === 'Integrantes' ? 'active' : ''}`} onClick={() => onNavigate('Integrantes')}>
            <Icon name="settings" />
            <span>Integrantes</span>
          </button>}
        </nav>
        <div className="sidebar-bottom">
          <div className="user-row">
            <span className="user-avatar">{auth.usuario.username.slice(0, 2).toUpperCase()}</span>
            <span><strong>{auth.usuario.username}</strong><small>{negocio.rol}</small></span>
            <button className="more-button" onClick={onLogout} aria-label="Cerrar sesión">Salir</button>
          </div>
        </div>
      </aside>
    </>
  )
}
