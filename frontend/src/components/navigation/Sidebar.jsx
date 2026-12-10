import Icon from '../ui/Icon'
import logo from '../../assets/InteliStock.jpeg'

const navigation = [
  { label: 'Resumen', icon: 'grid', group: 'Operar' },
  { label: 'Ventas', icon: 'cart', group: 'Operar' },
  { label: 'Predicciones', icon: 'trend', group: 'Analizar' },
  { label: 'Mi negocio', icon: 'building', group: 'Analizar' },
]

export default function Sidebar({ activeView, onNavigate, open, onClose, auth, negocio, onBusinessChange, onLogout }) {
  const groups = ['Operar', 'Analizar']
  const canAdminister = Boolean(negocio) && negocio.rol !== 'usuario'
  const esSuperadministrador = Boolean(auth.es_superadministrador)
  return (
    <>
      {open && <div className="sidebar-overlay" onClick={onClose} aria-hidden="true" />}
      <aside id="primary-sidebar" className={`sidebar ${open ? 'open' : ''}`} aria-label="Menú lateral">
        <div className="brand">
          <img src={logo} alt="" className="brand-mark" />
          <span>inteli<em>stock</em></span>
        </div>
        {negocio ? (
          <label className="workspace-switcher">
            <span className="workspace-avatar">{negocio.nombre.slice(0, 1).toUpperCase()}</span>
            <span><strong>{negocio.nombre}</strong><small>Negocio activo</small></span>
            <select aria-label="Elegir negocio" value={negocio.negocio_id} onChange={(event) => onBusinessChange(Number(event.target.value))}>
              {auth.negocios.map((item) => <option key={item.negocio_id} value={item.negocio_id}>{item.nombre}</option>)}
            </select>
          </label>
        ) : (
          <div className="workspace-switcher is-platform">
            <span className="workspace-avatar">P</span>
            <span><strong>Plataforma</strong><small>Superadministración</small></span>
          </div>
        )}
        <nav aria-label="Navegación principal">
          {negocio && groups.map((group, index) => <div className="nav-group" key={group}>
            <p className={`nav-label ${index ? 'nav-label-spaced' : ''}`}>{group}</p>
            {navigation.filter((item) => item.group === group).map((item) => (
              <button type="button" className={`nav-item ${activeView === item.label ? 'active' : ''}`} key={item.label}
                aria-current={activeView === item.label ? 'page' : undefined} onClick={() => onNavigate(item.label)}>
                <Icon name={item.icon} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>)}
          {canAdminister && <div className="nav-group">
            <p className="nav-label nav-label-spaced">Administrar</p>
            <button className={`nav-item ${activeView === 'Productos' ? 'active' : ''}`} onClick={() => onNavigate('Productos')}>
              <Icon name="database" />
              <span>Productos</span>
            </button>
            <button className={`nav-item ${activeView === 'Integrantes' ? 'active' : ''}`} onClick={() => onNavigate('Integrantes')}>
              <Icon name="users" />
              <span>Integrantes</span>
            </button>
            <button className={`nav-item ${activeView === 'Calendario operativo' ? 'active' : ''}`} onClick={() => onNavigate('Calendario operativo')}>
              <Icon name="settings" />
              <span>Calendario operativo</span>
            </button>
          </div>}
          {esSuperadministrador && <div className="nav-group">
            <p className="nav-label nav-label-spaced">Plataforma</p>
            <button type="button" className={`nav-item ${activeView === 'Plataforma' ? 'active' : ''}`}
              aria-current={activeView === 'Plataforma' ? 'page' : undefined} onClick={() => onNavigate('Plataforma')}>
              <Icon name="shield" />
              <span>Administración</span>
            </button>
          </div>}
          <div className="nav-group">
            <p className="nav-label nav-label-spaced">Cuenta</p>
            <button type="button" className={`nav-item ${activeView === 'Mi cuenta' ? 'active' : ''}`}
              aria-current={activeView === 'Mi cuenta' ? 'page' : undefined} onClick={() => onNavigate('Mi cuenta')}>
              <Icon name="settings" />
              <span>Mi cuenta</span>
            </button>
          </div>
        </nav>
        <div className="sidebar-bottom">
          <div className="user-row">
            <span className="user-avatar">{auth.usuario.username.slice(0, 2).toUpperCase()}</span>
            <span className="user-copy"><strong title={auth.usuario.username}>{auth.usuario.username}</strong><small>{negocio ? negocio.rol : 'superadministrador'}</small></span>
            <button className="more-button" onClick={onLogout} aria-label="Salir">Salir</button>
          </div>
        </div>
      </aside>
    </>
  )
}
