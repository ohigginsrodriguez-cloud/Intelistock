import { Link } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { platformKeys } from '@/shared/api/keys'
import type { JobState } from '@/shared/api/types'
import { Badge, PageHeader, Pagination } from '@/shared/components/ui/Display'
import { Field } from '@/shared/components/forms/Field'
import { EmptyState, ErrorState, SkeletonRows } from '@/shared/components/feedback/States'
import { formatDateTime, formatQuantity } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { useUrlState } from '@/shared/hooks/useUrlState'
import { listJobs } from '../api'
import { JOB } from '../labels'

const PAGE_SIZE = 50
const DEFAULTS = { estado: '' }

function duration(start: string | null, end: string | null): string {
  if (!start || !end) return '—'
  const seconds = Math.max(0, Math.round((new Date(`${end}Z`).getTime() - new Date(`${start}Z`).getTime()) / 1000))
  return seconds < 60 ? `${seconds} s` : `${Math.round(seconds / 60)} min`
}

export default function JobsPage() {
  useDocumentTitle('Trabajos de predicción', 'Consola')
  const { values, offset, set } = useUrlState(DEFAULTS)
  const jobs = useQuery({
    queryKey: [...platformKeys.jobs, values, offset],
    queryFn: ({ signal }) => listJobs(values.estado as JobState | '', offset, PAGE_SIZE, signal),
    placeholderData: keepPreviousData,
    refetchInterval: 15_000,
  })
  return (
    <div className="page">
      <PageHeader title="Trabajos de predicción" description="Actualizaciones de predicciones solicitadas por los negocios y procesadas en segundo plano." />
      <section className="card">
        <div className="filter-bar">
          <Field label="Estado">
            {(control) => (
              <select {...control} className="select" value={values.estado} onChange={(event) => set({ estado: event.target.value })}>
                <option value="">Todos</option>
                <option value="pendiente">En espera</option>
                <option value="ejecutando">En curso</option>
                <option value="completado">Completados</option>
                <option value="fallido">Fallidos</option>
              </select>
            )}
          </Field>
        </div>
        {jobs.isError ? <ErrorState error={jobs.error} onRetry={() => void jobs.refetch()} />
          : jobs.data?.total === 0 ? <EmptyState title="Sin trabajos registrados" /> : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th scope="col">Trabajo</th><th scope="col">Negocio</th><th scope="col">Estado</th><th scope="col">Solicitado</th><th scope="col" className="num hide-sm">Duración</th><th scope="col" className="hide-sm">Resultado</th></tr>
                </thead>
                {jobs.isPending ? <SkeletonRows columns={6} /> : (
                  <tbody>
                    {jobs.data?.items.map((job) => (
                      <tr key={job.trabajo_id}>
                        <td className="tabular">#{job.trabajo_id}</td>
                        <td><Link to={`/admin/negocios/${job.negocio_id}`}>{job.negocio_nombre}</Link></td>
                        <td><Badge tone={JOB[job.estado].tone}>{JOB[job.estado].label}</Badge></td>
                        <td>{formatDateTime(job.solicitado_en)}</td>
                        <td className="num hide-sm">{duration(job.iniciado_en, job.terminado_en)}</td>
                        <td className="hide-sm">
                          {job.estado === 'fallido' ? job.error ?? 'Error sin detalle'
                            : job.productos_entrenados !== null ? `${formatQuantity(job.productos_entrenados)} productos` : '—'}
                          {job.estado === 'ejecutando' && job.ultimo_latido && <span className="cell-sub">Último latido: {formatDateTime(job.ultimo_latido)}</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                )}
              </table>
            </div>
          )}
        {jobs.data && <Pagination offset={offset} limit={PAGE_SIZE} total={jobs.data.total} onChange={(next) => set({ offset: next })} />}
      </section>
    </div>
  )
}
