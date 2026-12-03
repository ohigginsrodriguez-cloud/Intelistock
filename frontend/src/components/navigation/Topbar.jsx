import Icon from '../ui/Icon'

export default function Topbar({ activeView, query, onQueryChange, onOpenModal, onMenuClick, auth, negocio }) {
  return (
    <header className="topbar">
      <button className="mobile-menu" aria-label="Abrir menú" onClick={onMenuClick}>☰</button>
      <div className="breadcrumb">
        <span className="breadcrumb-dot" />
        <span>Intelistock</span>
        <span>/</span>
        <strong>{activeView}</strong>
      </div>
      <div className="topbar-actions">
        <label className="search-box">
          <Icon name="search" />
          <input value={query} onChange={(event) => onQueryChange(event.target.value)} placeholder="Buscar producto o SKU..." />
        </label>
        <button className="icon-button notification" aria-label="Notificaciones" onClick={() => onOpenModal({ eyebrow: 'Notificaciones', title: 'Alertas aún no configuradas', children: <p>Las reglas de alertas siguen pendientes de definición.</p> })}>
          <Icon name="bell" />
        </button>
        <button className="top-avatar" onClick={() => onOpenModal({ eyebrow: 'Cuenta', title: auth.usuario.username, children: <p>{negocio.rol} en {negocio.nombre}.</p> })}>{auth.usuario.username.slice(0, 2).toUpperCase()}</button>
      </div>
    </header>
  )
}
