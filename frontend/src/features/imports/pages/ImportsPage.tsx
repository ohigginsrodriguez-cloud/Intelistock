import { useNavigate } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { FileUp, Plus } from 'lucide-react'
import { businessKeys } from '@/shared/api/keys'
import { useBusiness } from '@/shared/context/business'
import { ButtonLink } from '@/shared/components/ui/Button'
import { PageHeader, Pagination } from '@/shared/components/ui/Display'
import { EmptyState, ErrorState, SkeletonRows } from '@/shared/components/feedback/States'
import { formatDateTime, formatQuantity } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { useUrlState } from '@/shared/hooks/useUrlState'
import { listImports } from '../api'
import { ImportsNav } from '../components/ImportsNav'

const PAGE_SIZE = 25
const DEFAULTS = {}

export default function ImportsPage() {
  useDocumentTitle('Importaciones')
  const { businessId, basePath } = useBusiness()
  const navigate = useNavigate()
  const { offset, set } = useUrlState(DEFAULTS)
  const imports = useQuery({
    queryKey: [...businessKeys.imports(businessId), offset],
    queryFn: ({ signal }) => listImports(businessId, offset, PAGE_SIZE, signal),
    placeholderData: keepPreviousData,
  })

  return (
    <div className="page">
      <PageHeader title="Importaciones"
        description="Carga ventas de periodos anteriores desde un archivo. Las importaciones no modifican existencias."
        actions={<ButtonLink to={`${basePath}/importaciones/nueva`} variant="primary" icon={<Plus aria-hidden="true" />}>Nueva importación</ButtonLink>} />
      <ImportsNav />
      <section className="card" aria-label="Historial de importaciones">
        {imports.isError ? <ErrorState error={imports.error} onRetry={() => void imports.refetch()} />
          : imports.data?.total === 0 ? (
            <EmptyState title="Aún no hay importaciones" icon={<FileUp aria-hidden="true" />}
              action={<ButtonLink to={`${basePath}/importaciones/nueva`} variant="primary">Importar historial</ButtonLink>}>
              Si llevas registro de ventas anteriores en Excel o CSV, impórtalo para mejorar las predicciones.
            </EmptyState>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr-only">Importaciones de la más reciente a la más antigua</caption>
                <thead>
                  <tr>
                    <th scope="col">Archivo</th>
                    <th scope="col">Fecha</th>
                    <th scope="col" className="hide-sm">Importó</th>
                    <th scope="col" className="num">Filas aceptadas</th>
                    <th scope="col" className="num">Omitidas</th>
                  </tr>
                </thead>
                {imports.isPending ? <SkeletonRows columns={5} /> : (
                  <tbody>
                    {imports.data?.items.map((item) => {
                      const href = `${basePath}/importaciones/${item.importacion_id}`
                      return (
                        <tr key={item.importacion_id} className="is-clickable" onClick={() => navigate(href)}>
                          <td><a className="cell-title" href={href} onClick={(event) => { event.preventDefault(); navigate(href) }}>
                            {item.nombre_archivo ?? `Importación #${item.importacion_id}`}
                          </a></td>
                          <td>{item.importada_en ? formatDateTime(item.importada_en) : <span className="text-muted">Sin dato</span>}</td>
                          <td className="hide-sm">{item.importada_por_nombre ?? '—'}</td>
                          <td className="num">{formatQuantity(item.filas_insertadas)}</td>
                          <td className="num">{formatQuantity(item.filas_omitidas)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                )}
              </table>
            </div>
          )}
        {imports.data && <Pagination offset={offset} limit={PAGE_SIZE} total={imports.data.total} onChange={(next) => set({ offset: next })} />}
      </section>
    </div>
  )
}
