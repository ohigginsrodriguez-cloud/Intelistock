import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { platformKeys } from '@/shared/api/keys'
import { MetricCard, PageHeader } from '@/shared/components/ui/Display'
import { ButtonLink } from '@/shared/components/ui/Button'
import { Alert, ErrorState } from '@/shared/components/feedback/States'
import { formatQuantity } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { fetchSummary } from '../api'

export default function PlatformDashboardPage() {
  useDocumentTitle('Resumen', 'Consola')
  const summary = useQuery({ queryKey: platformKeys.summary, queryFn: ({ signal }) => fetchSummary(signal), refetchInterval: 60_000 })
  const data = summary.data
  const loading = summary.isPending
  return (
    <div className="page">
      <PageHeader title="Resumen de la plataforma" description="Estado de los negocios, suscripciones y procesos de IntelliStock."
        actions={<ButtonLink to="/admin/invitaciones" variant="primary">Invitar un negocio</ButtonLink>} />
      {summary.isError ? <div className="card"><ErrorState error={summary.error} onRetry={() => void summary.refetch()} /></div> : (
        <>
          {data && data.revisiones_admin_pendientes.length > 0 && (
            <Alert tone="warning" title="Revisa los accesos de plataforma asignados por la actualización">
              <p>
                Al separar el acceso de plataforma de los roles de negocio se tomaron estas decisiones. Confírmalas o
                corrígelas desde el servidor con <code>python manage_platform_admins.py review</code>.
              </p>
              <ul>
                {data.revisiones_admin_pendientes.map((item) => (
                  <li key={item.usuario_id}>
                    <strong>{item.username}</strong>: {item.es_admin_plataforma ? 'tiene acceso de plataforma' : 'quedó sin acceso de plataforma'}
                    {item.decision === 'excluido' ? ' (era dueño de un negocio aprovisionado)' : ''}
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          <section aria-labelledby="negocios-resumen" className="stack">
            <h2 id="negocios-resumen">Negocios</h2>
            <div className="metric-grid">
              <MetricCard label="Negocios registrados" loading={loading} value={formatQuantity(data?.negocios.total)} />
              <MetricCard label="Con acceso activo" loading={loading} value={formatQuantity(data?.negocios.acceso.activo)} />
              <MetricCard label="Suspendidos" loading={loading} value={formatQuantity(data?.negocios.acceso.suspendido)} hint="Suspendidos manualmente" />
              <MetricCard label="Vencidos" loading={loading} value={formatQuantity(data?.negocios.acceso.vencido)} hint="Activos con fecha de vencimiento pasada" />
            </div>
          </section>
          <section aria-labelledby="suscripciones-resumen" className="stack">
            <h2 id="suscripciones-resumen">Vencimientos</h2>
            <div className="metric-grid">
              <MetricCard label="Por vencer" loading={loading} value={formatQuantity(data?.negocios.proximidad.por_vencer)}
                hint={data ? `Vencen en los próximos ${data.dias_por_vencer} días` : undefined} />
              <MetricCard label="Sin fecha de vencimiento" loading={loading} value={formatQuantity(data?.negocios.proximidad.sin_vencimiento)} />
              <MetricCard label="Invitaciones pendientes" loading={loading} value={formatQuantity(data?.invitaciones_pendientes)} />
              <MetricCard label="Cuentas activas" loading={loading} value={formatQuantity(data?.usuarios_activos)} />
            </div>
            <p className="text-sm text-muted">
              Las categorías de vencimiento no son excluyentes con el acceso: un negocio suspendido también puede estar por vencer.{' '}
              <Link to="/admin/negocios?estado=por_vencer">Ver negocios por vencer</Link>
            </p>
          </section>
          <section aria-labelledby="procesos-resumen" className="stack">
            <h2 id="procesos-resumen">Procesos de predicción</h2>
            <div className="metric-grid">
              <MetricCard label="En curso" loading={loading} value={formatQuantity(data?.trabajos.en_curso)} />
              <MetricCard label="Fallidos (7 días)" loading={loading} value={formatQuantity(data?.trabajos.fallidos_7_dias)} />
              <MetricCard label="Completados (7 días)" loading={loading} value={formatQuantity(data?.trabajos.completados_7_dias)} />
            </div>
            <p className="text-sm"><Link to="/admin/trabajos">Ver trabajos</Link></p>
          </section>
        </>
      )}
    </div>
  )
}
