import { useState } from 'react'
import { useNavigate } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Download, History, Plus, Receipt } from 'lucide-react'
import { businessKeys } from '@/shared/api/keys'
import { useBusiness } from '@/shared/context/business'
import { Button, ButtonLink } from '@/shared/components/ui/Button'
import { Badge, PageHeader, Pagination } from '@/shared/components/ui/Display'
import { Field } from '@/shared/components/forms/Field'
import { Alert, EmptyState, ErrorState, SkeletonRows } from '@/shared/components/feedback/States'
import { errorMessage } from '@/shared/lib/errors'
import { useToast } from '@/shared/context/toast'
import { formatDate, formatQuantity, formatTime } from '@/shared/lib/format'
import { formatMoney } from '@/shared/lib/money'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { useUrlState } from '@/shared/hooks/useUrlState'
import { exportSales, listSales, type SalesFilters } from '../api'
import { originLabel, statusBadge } from '../labels'

const PAGE_SIZE = 25
const DEFAULTS = { desde: '', hasta: '', origen: '', estado: '', venta_id: '' }

export default function SalesHistoryPage() {
  useDocumentTitle('Ventas')
  const { businessId, basePath, isAdmin } = useBusiness()
  const navigate = useNavigate()
  const toast = useToast()
  const { values, offset, set } = useUrlState(DEFAULTS)
  const [exporting, setExporting] = useState(false)
  const filters: SalesFilters = { ...values }
  const rangeInvalid = Boolean(values.desde && values.hasta && values.desde > values.hasta)

  const sales = useQuery({
    queryKey: [...businessKeys.sales(businessId), 'lista', filters, offset],
    queryFn: ({ signal }) => listSales(businessId, filters, offset, PAGE_SIZE, signal),
    placeholderData: keepPreviousData,
    enabled: !rangeInvalid,
  })

  const filtered = Object.values(values).some(Boolean)
  const exportAll = async () => {
    setExporting(true)
    try {
      await exportSales(businessId, filters)
    } catch (error) {
      toast.error('No se pudo exportar', errorMessage(error))
    } finally {
      setExporting(false)
    }
  }

  return (
    <div className="page">
      <PageHeader
        title="Ventas"
        description="Historial de tickets, capturas históricas e importaciones del negocio."
        actions={(
          <>
            {isAdmin && <ButtonLink to={`${basePath}/ventas/historica`} icon={<History aria-hidden="true" />}>Captura histórica</ButtonLink>}
            <ButtonLink to={`${basePath}/ventas/nueva`} variant="primary" icon={<Plus aria-hidden="true" />}>Nueva venta</ButtonLink>
          </>
        )}
      />

      <section className="card" aria-labelledby="historial-titulo">
        <h2 id="historial-titulo" className="sr-only">Historial de ventas</h2>
        <form className="filter-bar" role="search" aria-label="Filtrar ventas" onSubmit={(event) => event.preventDefault()}>
          <Field label="Desde">
            {(control) => <input {...control} type="date" className="input" value={values.desde} max={values.hasta || undefined} onChange={(event) => set({ desde: event.target.value })} />}
          </Field>
          <Field label="Hasta" error={rangeInvalid ? 'Debe ser igual o posterior a «Desde».' : null}>
            {(control) => <input {...control} type="date" className="input" value={values.hasta} onChange={(event) => set({ hasta: event.target.value })} />}
          </Field>
          <Field label="Tipo">
            {(control) => (
              <select {...control} className="select" value={values.origen} onChange={(event) => set({ origen: event.target.value })}>
                <option value="">Todos</option>
                <option value="caja">Tickets</option>
                <option value="captura_manual">Capturas históricas</option>
                <option value="importacion">Importaciones</option>
                <option value="legado">Registros anteriores</option>
              </select>
            )}
          </Field>
          <Field label="Estado">
            {(control) => (
              <select {...control} className="select" value={values.estado} onChange={(event) => set({ estado: event.target.value })}>
                <option value="">Todos</option>
                <option value="vigente">Vigentes</option>
                <option value="anulada">Anuladas</option>
              </select>
            )}
          </Field>
          <Field label="Folio">
            {(control) => <input {...control} className="input" inputMode="numeric" value={values.venta_id}
              onChange={(event) => set({ venta_id: event.target.value.replace(/\D/g, '') })} placeholder="Ej. 128" />}
          </Field>
          <div className="row" style={{ marginLeft: 'auto' }}>
            {filtered && <Button variant="ghost" onClick={() => set({ desde: '', hasta: '', origen: '', estado: '', venta_id: '' })}>Limpiar filtros</Button>}
            <Button icon={<Download aria-hidden="true" />} loading={exporting} disabled={!sales.data?.total}
              onClick={exportAll} title="Exporta todas las ventas que cumplen los filtros">
              Exportar CSV
            </Button>
          </div>
        </form>

        {sales.data && sales.data.total > 0 && (
          <p className="text-sm text-secondary" style={{ padding: 'var(--space-3) var(--space-4) 0' }} aria-live="polite">
            {formatQuantity(sales.data.total)} {sales.data.total === 1 ? 'venta' : 'ventas'}{filtered ? ' con los filtros aplicados' : ''}.
            La exportación incluye todas, no solo esta página.
          </p>
        )}

        {sales.isError ? (
          <ErrorState error={sales.error} onRetry={() => void sales.refetch()} />
        ) : sales.data?.total === 0 ? (
          filtered
            ? <EmptyState title="Ninguna venta coincide con los filtros">Prueba con otro rango de fechas o limpia los filtros.</EmptyState>
            : <EmptyState title="Aún no hay ventas" icon={<Receipt aria-hidden="true" />}
              action={<ButtonLink to={`${basePath}/ventas/nueva`} variant="primary">Registrar la primera venta</ButtonLink>}>
              Las ventas registradas en caja aparecerán aquí.
            </EmptyState>
        ) : (
          <div className="table-wrap" aria-busy={sales.isFetching}>
            <table className="table">
              <caption className="sr-only">Ventas ordenadas de la más reciente a la más antigua</caption>
              <thead>
                <tr>
                  <th scope="col">Folio</th>
                  <th scope="col">Fecha</th>
                  <th scope="col">Tipo</th>
                  <th scope="col" className="num hide-sm">Productos</th>
                  <th scope="col" className="hide-sm">Registró</th>
                  <th scope="col">Estado</th>
                  <th scope="col" className="num">Total</th>
                </tr>
              </thead>
              {sales.isPending ? <SkeletonRows columns={7} /> : (
                <tbody>
                  {sales.data?.items.map((sale) => {
                    const status = statusBadge(sale)
                    const go = () => navigate(`${basePath}/ventas/${sale.venta_id}`)
                    return (
                      <tr key={sale.venta_id} className="is-clickable" onClick={go}>
                        <td>
                          <a href={`${basePath}/ventas/${sale.venta_id}`} className="cell-title tabular"
                            onClick={(event) => { event.preventDefault(); go() }}>#{sale.venta_id}</a>
                        </td>
                        <td>
                          {formatDate(sale.fecha_local)}
                          {sale.tipo_venta === 'actual' && <span className="cell-sub">{formatTime(sale.fecha_hora)}</span>}
                        </td>
                        <td>{originLabel(sale)}</td>
                        <td className="num hide-sm">{formatQuantity(sale.unidades)} u.</td>
                        <td className="hide-sm">{sale.registrada_por_nombre ?? <span className="text-muted">—</span>}</td>
                        <td><Badge tone={status.tone}>{status.label}</Badge></td>
                        <td className="num">{formatMoney(sale.total)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              )}
            </table>
          </div>
        )}
        {sales.data && (
          <Pagination offset={offset} limit={PAGE_SIZE} total={sales.data.total} busy={sales.isFetching}
            label="Páginas del historial" onChange={(next) => set({ offset: next })} />
        )}
      </section>
      <Alert tone="neutral">
        Las importaciones agrupan las ventas de un día en un solo registro: son totales diarios, no tickets
        individuales, por eso no cuentan para el número de tickets ni el ticket promedio.
      </Alert>
    </div>
  )
}
