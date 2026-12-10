import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { ArrowLeftRight } from 'lucide-react'
import { businessKeys } from '@/shared/api/keys'
import { useBusiness } from '@/shared/context/business'
import { Button } from '@/shared/components/ui/Button'
import { PageHeader, Pagination } from '@/shared/components/ui/Display'
import { Field } from '@/shared/components/forms/Field'
import { EmptyState, ErrorState } from '@/shared/components/feedback/States'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { useUrlState } from '@/shared/hooks/useUrlState'
import { listMovements, type MovementFilters } from '../api'
import { InventoryNav } from '../components/InventoryNav'
import { MovementsTable } from '../components/MovementsTable'

const PAGE_SIZE = 50
const DEFAULTS = { tipo: '', desde: '', hasta: '' }

export default function MovementsPage() {
  useDocumentTitle('Movimientos de inventario')
  const { businessId } = useBusiness()
  const { values, offset, set } = useUrlState(DEFAULTS)
  const invalid = Boolean(values.desde && values.hasta && values.desde > values.hasta)
  const movements = useQuery({
    queryKey: [...businessKeys.movements(businessId), values, offset],
    queryFn: ({ signal }) => listMovements(businessId, values as MovementFilters, offset, PAGE_SIZE, signal),
    placeholderData: keepPreviousData,
    enabled: !invalid,
  })
  const filtered = Object.values(values).some(Boolean)

  return (
    <div className="page">
      <PageHeader title="Inventario" description="Cada cambio de existencias queda registrado con su motivo y responsable." />
      <InventoryNav />
      <section className="card" aria-label="Movimientos de inventario">
        <div className="filter-bar" role="search">
          <Field label="Tipo de movimiento">
            {(control) => (
              <select {...control} className="select" value={values.tipo} onChange={(event) => set({ tipo: event.target.value })}>
                <option value="">Todos</option>
                <option value="entrada">Entradas</option>
                <option value="salida">Ventas</option>
                <option value="ajuste">Ajustes</option>
                <option value="reversion_venta">Anulaciones de venta</option>
              </select>
            )}
          </Field>
          <Field label="Desde">
            {(control) => <input {...control} type="date" className="input" value={values.desde} onChange={(event) => set({ desde: event.target.value })} />}
          </Field>
          <Field label="Hasta" error={invalid ? 'Debe ser igual o posterior a «Desde».' : null}>
            {(control) => <input {...control} type="date" className="input" value={values.hasta} onChange={(event) => set({ hasta: event.target.value })} />}
          </Field>
          {filtered && <Button variant="ghost" onClick={() => set({ tipo: '', desde: '', hasta: '' })}>Limpiar filtros</Button>}
        </div>
        {movements.isError ? <ErrorState error={movements.error} onRetry={() => void movements.refetch()} />
          : movements.data?.total === 0
            ? <EmptyState title={filtered ? 'Ningún movimiento coincide' : 'Aún no hay movimientos'} icon={<ArrowLeftRight aria-hidden="true" />}>
              {filtered ? 'Cambia los filtros para ver otros movimientos.' : 'Las ventas, entradas y ajustes aparecerán aquí.'}
            </EmptyState>
            : <MovementsTable movements={movements.data?.items ?? []} loading={movements.isPending} />}
        {movements.data && (
          <Pagination offset={offset} limit={PAGE_SIZE} total={movements.data.total} busy={movements.isFetching}
            label="Páginas de movimientos" onChange={(next) => set({ offset: next })} />
        )}
      </section>
    </div>
  )
}
