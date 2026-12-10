import { useCallback, useEffect, useState } from 'react'
import { listarNegociosSuscripcion, obtenerMensajeError } from '../../routes/api'
import InvitationCard from './InvitationCard'
import SubscriptionAdminCard from './SubscriptionAdminCard'
import { estadoSuscripcion } from './estadoSuscripcion'

export default function PlatformAdminPage({ onUpdated }) {
  const [negocios, setNegocios] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    try {
      const data = await listarNegociosSuscripcion()
      setNegocios(data)
      setError('')
    } catch (err) {
      setError(obtenerMensajeError(err, 'No se pudieron cargar los negocios.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga asíncrona del listado de plataforma
    refresh()
  }, [refresh])

  const activos = negocios.filter((negocio) => estadoSuscripcion(negocio) === 'Activo').length
  const pendientes = negocios.length - activos

  return (
    <div className="page-content platform-page">
      <section className="workspace-hero">
        <div>
          <p className="eyebrow">SUPERADMINISTRACIÓN</p>
          <h1>Plataforma</h1>
          <p className="subtitle">Gestiona negocios, invitaciones y vigencias sin depender de un negocio activo.</p>
        </div>
        <span className="account-badge">Acceso de plataforma</span>
      </section>

      <section className="platform-kpis" aria-label="Resumen de la plataforma">
        <article className="platform-kpi">
          <span>Negocios totales</span>
          <strong>{loading ? '—' : negocios.length}</strong>
        </article>
        <article className="platform-kpi is-ok">
          <span>Activos</span>
          <strong>{loading ? '—' : activos}</strong>
        </article>
        <article className="platform-kpi is-warn">
          <span>Suspendidos / por vencer</span>
          <strong>{loading ? '—' : pendientes}</strong>
        </article>
      </section>

      <InvitationCard />

      <SubscriptionAdminCard
        negocios={negocios}
        loading={loading}
        error={error}
        onRefresh={refresh}
        onUpdated={onUpdated}
      />
    </div>
  )
}
