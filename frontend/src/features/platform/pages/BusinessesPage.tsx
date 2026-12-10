import { useNavigate } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { platformKeys } from '@/shared/api/keys'
import { Badge, PageHeader, Pagination, SearchInput } from '@/shared/components/ui/Display'
import { Field } from '@/shared/components/forms/Field'
import { EmptyState, ErrorState, SkeletonRows } from '@/shared/components/feedback/States'
import { formatDate, formatQuantity } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { useUrlState } from '@/shared/hooks/useUrlState'
import { listBusinesses } from '../api'
import { ACCESS, PROXIMITY } from '../labels'

const PAGE_SIZE = 25
const DEFAULTS = { q: '', estado: '' }

export default function BusinessesPage() {
  useDocumentTitle('Negocios', 'Consola')
  const navigate = useNavigate()
  const { values, offset, set } = useUrlState(DEFAULTS)
  const businesses = useQuery({
    queryKey: [...platformKeys.businesses, values, offset],
    queryFn: ({ signal }) => listBusinesses(values, offset, PAGE_SIZE, signal),
    placeholderData: keepPreviousData,
  })
  return (
    <div className="page">
      <PageHeader title="Negocios" description="Suscripción y equipo de cada negocio. La consola no muestra ventas ni inventario." />
      <section className="card">
        <div className="filter-bar" role="search">
          <div className="field field-search">
            <label className="field-label" htmlFor="buscar-negocio">Buscar</label>
            <SearchInput id="buscar-negocio" label="Buscar negocio por nombre" value={values.q} onChange={(q) => set({ q })} />
          </div>
          <Field label="Situación">
            {(control) => (
              <select {...control} className="select" value={values.estado} onChange={(event) => set({ estado: event.target.value })}>
                <option value="">Todos</option>
                <option value="activo">Con acceso activo</option>
                <option value="por_vencer">Por vencer</option>
                <option value="vencido">Vencidos</option>
                <option value="suspendido">Suspendidos</option>
              </select>
            )}
          </Field>
        </div>
        {businesses.isError ? <ErrorState error={businesses.error} onRetry={() => void businesses.refetch()} />
          : businesses.data?.total === 0 ? <EmptyState title="Ningún negocio coincide" /> : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Negocio</th>
                    <th scope="col">Acceso</th>
                    <th scope="col">Vencimiento</th>
                    <th scope="col" className="num hide-sm">Integrantes</th>
                    <th scope="col" className="num hide-sm">Productos</th>
                  </tr>
                </thead>
                {businesses.isPending ? <SkeletonRows columns={5} /> : (
                  <tbody>
                    {businesses.data?.items.map((business) => {
                      const href = `/admin/negocios/${business.negocio_id}`
                      return (
                        <tr key={business.negocio_id} className="is-clickable" onClick={() => navigate(href)}>
                          <td><a className="cell-title" href={href} onClick={(event) => { event.preventDefault(); navigate(href) }}>{business.nombre}</a></td>
                          <td><Badge tone={ACCESS[business.estado_acceso].tone}>{ACCESS[business.estado_acceso].label}</Badge></td>
                          <td>
                            {business.suscripcion_vence_el ? formatDate(business.suscripcion_vence_el) : '—'}
                            {['por_vencer', 'vencida'].includes(business.proximidad_vencimiento) && (
                              <> <Badge tone={PROXIMITY[business.proximidad_vencimiento].tone}>{PROXIMITY[business.proximidad_vencimiento].label}</Badge></>
                            )}
                          </td>
                          <td className="num hide-sm">{formatQuantity(business.total_integrantes)}</td>
                          <td className="num hide-sm">{formatQuantity(business.total_productos)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                )}
              </table>
            </div>
          )}
        {businesses.data && <Pagination offset={offset} limit={PAGE_SIZE} total={businesses.data.total} onChange={(next) => set({ offset: next })} />}
      </section>
    </div>
  )
}
