import { useEffect, useState } from 'react'
import { obtenerResumenNegocio } from '../../routes/api'

export default function BusinessPage({ negocioId }) {
  const [resumen, setResumen] = useState(null)
  const [dataSource, setDataSource] = useState('loading')
  const [error, setError] = useState(null)

  useEffect(() => {
    let cancelled = false
    obtenerResumenNegocio(negocioId)
      .then((data) => {
        if (!cancelled) {
          setResumen(data)
          setDataSource('backend')
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setDataSource('error')
          setError(err.message?.replace('__DB_ERR__', '').replace('__CONN_ERR__', '') || 'No se pudo cargar la información del negocio.')
        }
      })
    return () => { cancelled = true }
  }, [negocioId])

  return (
    <div className="page-content workspace-page">
      <section className="workspace-hero">
        <div>
          <p className="eyebrow">PERFIL Y ACTIVIDAD</p>
          <h1>{resumen?.negocio?.nombre || 'Mi negocio'}</h1>
          <p className="subtitle">Contexto general de la operación conectada a IntelliStock.</p>
        </div>
        {resumen && <span className={`status-chip ${resumen.negocio.estado === 'activo' ? 'ok' : 'wait'}`}><i /><span>{resumen.negocio.estado}</span></span>}
      </section>

      {dataSource === 'error' && (
        <div className="notice notice-danger" role="alert">
          <span>⚠</span><span>{error}</span>
        </div>
      )}

      {dataSource === 'loading' && (
        <div className="notice notice-info" role="status">
          <span className="status-pulse" /><span>Cargando información del negocio...</span>
        </div>
      )}

      {resumen && (
        <>
          <section className="workspace-cards business-metrics">
            <article className="workspace-card"><span>PRODUCTOS REGISTRADOS</span><strong>{resumen.total_productos}</strong><small>En el catálogo</small></article>
            <article className="workspace-card"><span>CATEGORÍAS</span><strong>{resumen.total_categorias}</strong><small>Distintas en el catálogo</small></article>
            <article className="workspace-card"><span>VENTAS REGISTRADAS</span><strong>{resumen.total_ventas}</strong><small>Tickets totales</small></article>
            <article className="workspace-card"><span>INGRESOS REGISTRADOS</span><strong>${resumen.ingresos_totales.toLocaleString('es-MX', { maximumFractionDigits: 0 })}</strong><small>Acumulado histórico</small></article>
          </section>

          <section className="panel business-profile">
            <div className="table-header">
              <div>
                <p className="panel-kicker">DATOS GENERALES</p>
                <h2>Perfil del negocio</h2>
              </div>
            </div>
            <dl className="profile-details">
              <div><dt>Nombre comercial</dt><dd>{resumen.negocio.nombre}</dd></div>
              <div><dt>RFC</dt><dd>{resumen.negocio.rfc || 'No registrado'}</dd></div>
              <div><dt>Estado</dt><dd><span className={`row-status ${resumen.negocio.estado === 'activo' ? 'good' : ''}`}>{resumen.negocio.estado}</span></dd></div>
              <div><dt>Identificador</dt><dd>Negocio #{resumen.negocio.negocio_id || negocioId}</dd></div>
            </dl>
            <div className="notice notice-neutral"><strong>Alcance actual.</strong> Las existencias se consolidan a nivel del negocio; almacenes y sucursales aún no están definidos.</div>
          </section>
        </>
      )}
    </div>
  )
}
