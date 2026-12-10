import { Link } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { platformKeys } from '@/shared/api/keys'
import { PageHeader, Pagination } from '@/shared/components/ui/Display'
import { Field } from '@/shared/components/forms/Field'
import { EmptyState, ErrorState, SkeletonRows } from '@/shared/components/feedback/States'
import { formatDateTime } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { useUrlState } from '@/shared/hooks/useUrlState'
import { listAudit } from '../api'
import { PLATFORM_ACTIONS } from '../labels'

const PAGE_SIZE = 50
const DEFAULTS = { accion: '' }

export default function AuditPage() {
  useDocumentTitle('Auditoría', 'Consola')
  const { values, offset, set } = useUrlState(DEFAULTS)
  const audit = useQuery({
    queryKey: [...platformKeys.audit, values, offset],
    queryFn: ({ signal }) => listAudit(values.accion, offset, PAGE_SIZE, signal),
    placeholderData: keepPreviousData,
  })
  return (
    <div className="page">
      <PageHeader title="Auditoría" description="Acciones administrativas de la plataforma: suscripciones, invitaciones, accesos y consultas de soporte." />
      <section className="card">
        <div className="filter-bar">
          <Field label="Acción">
            {(control) => (
              <select {...control} className="select" value={values.accion} onChange={(event) => set({ accion: event.target.value })}>
                <option value="">Todas</option>
                {Object.entries(PLATFORM_ACTIONS).slice(0, 9).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            )}
          </Field>
        </div>
        {audit.isError ? <ErrorState error={audit.error} onRetry={() => void audit.refetch()} />
          : audit.data?.total === 0 ? <EmptyState title="Sin eventos" /> : (
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th scope="col">Fecha</th><th scope="col">Acción</th><th scope="col">Responsable</th><th scope="col" className="hide-sm">Negocio</th></tr></thead>
                {audit.isPending ? <SkeletonRows columns={4} /> : (
                  <tbody>
                    {audit.data?.items.map((event) => (
                      <tr key={event.evento_id}>
                        <td className="nowrap">{formatDateTime(event.fecha_hora)}</td>
                        <td>{PLATFORM_ACTIONS[event.accion] ?? event.accion}</td>
                        <td>{event.usuario_nombre ?? <span className="text-muted">Servidor</span>}</td>
                        <td className="hide-sm">{event.negocio_id ? <Link to={`/admin/negocios/${event.negocio_id}`}>Ver negocio</Link> : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                )}
              </table>
            </div>
          )}
        {audit.data && <Pagination offset={offset} limit={PAGE_SIZE} total={audit.data.total} onChange={(next) => set({ offset: next })} />}
      </section>
    </div>
  )
}
