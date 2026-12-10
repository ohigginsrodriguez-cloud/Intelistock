import Icon from '../ui/Icon'

export default function Topbar({ activeView, query, onQueryChange, onOpenModal, onMenuClick, menuOpen, auth, negocio, theme, onThemeChange }) {
  return (
    <header className="topbar">
      <button className="mobile-menu" aria-label="Abrir menú" aria-controls="primary-sidebar" aria-expanded={menuOpen} onClick={onMenuClick}>☰</button>
      <div className="breadcrumb">
        <span className="breadcrumb-dot" />
        <span>Intelistock</span>
        <span>/</span>
        <strong>{activeView}</strong>
      </div>
      <div className="topbar-actions">
        {activeView === 'Resumen' && <label className="search-box">
          <Icon name="search" />
          <input aria-label="Buscar producto o SKU" value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="Buscar producto o SKU..." />
        </label>}
        <button className="icon-button" aria-label={`Usar tema ${theme === 'dark' ? 'claro' : 'oscuro'}`} onClick={onThemeChange}>
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} />
        </button>
        <button className="icon-button notification" aria-label="Notificaciones" onClick={() => onOpenModal({ eyebrow: 'Notificaciones', title: 'Alertas aún no configuradas', children: <p>Las reglas de alertas siguen pendientes de definición.</p> })}>
          <Icon name="bell" />
        </button>
        <button className="top-avatar" aria-label={`Ver cuenta de ${auth.usuario.username}`} onClick={() => onOpenModal({ eyebrow: 'Cuenta', title: auth.usuario.username, children: <p>{negocio ? `${negocio.rol} en ${negocio.nombre}.` : 'Superadministrador de la plataforma.'}</p> })}>{auth.usuario.username.slice(0, 2).toUpperCase()}</button>
      </div>
    </header>
  )
}
