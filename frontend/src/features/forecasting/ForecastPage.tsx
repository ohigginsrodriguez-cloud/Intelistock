import { useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, RefreshCw, TrendingUp } from 'lucide-react'
import { ApiError } from '@/shared/api/client'
import { businessKeys } from '@/shared/api/keys'
import type { DataSufficiency, ForecastCatalogItem } from '@/shared/api/types'
import { useBusiness } from '@/shared/context/business'
import { Button } from '@/shared/components/ui/Button'
import { Badge, PageHeader, type BadgeTone } from '@/shared/components/ui/Display'
import { Alert, EmptyState, ErrorState, LoadingState } from '@/shared/components/feedback/States'
import { formatDateTime, formatQuantity, todayISO } from '@/shared/lib/format'
import { downloadCsv } from '@/shared/lib/csv'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { fetchCatalogForecast, fetchLatestJob, fetchReadiness, requestTraining, type Horizon, type HorizonUnit } from './api'

const SUFFICIENCY: Record<DataSufficiency, { label: string; tone: BadgeTone; help: string }> = {
  amplia: { label: 'Historial amplio', tone: 'success', help: '45 o más días con información.' },
  moderada: { label: 'Historial moderado', tone: 'info', help: 'Entre 20 y 44 días con información.' },
  limitada: { label: 'Historial limitado', tone: 'warning', help: 'Menos de 20 días con información: tómala como referencia inicial.' },
  sin_datos: { label: 'Sin información', tone: 'neutral', help: 'No hay días con información confirmada.' },
}

/** Un valor desconocido del servidor se muestra como «Sin información» en lugar de romper la pantalla. */
const sufficiencyOf = (value: DataSufficiency) => SUFFICIENCY[value] ?? SUFFICIENCY.sin_datos

const METHODS: Record<string, string> = {
  random_forest: 'Modelo de patrones (bosque aleatorio)',
  media_movil: 'Promedio de los últimos 7 días con información',
  ingenuo_estacional: 'Repetición del patrón semanal reciente',
  fallback_suavizado: 'Promedio ponderado (historial corto)',
  ninguno: 'Sin cálculo',
}

/** Unidades enteras: se redondea hacia arriba la estimación fraccionaria. */
function units(value: number): number {
  return Math.ceil(Number(value.toFixed(6)))
}

function TrainingStatus({ businessId }: { businessId: number }) {
  const queryClient = useQueryClient()
  const job = useQuery({
    queryKey: [...businessKeys.forecast(businessId), 'trabajo'],
    queryFn: ({ signal }) => fetchLatestJob(businessId, signal),
    // Consulta el estado real mientras el trabajo sigue en curso.
    refetchInterval: (current) => ['pendiente', 'ejecutando'].includes(current.state.data?.estado ?? '') ? 4000 : false,
  })
  const previous = job.data?.estado
  const [lastSeen, setLastSeen] = useState(previous)
  if (previous !== lastSeen) {
    setLastSeen(previous)
    if (lastSeen && ['pendiente', 'ejecutando'].includes(lastSeen) && previous === 'completado') {
      void queryClient.invalidateQueries({ queryKey: businessKeys.forecast(businessId) })
    }
  }
  const mutation = useMutation({
    mutationFn: () => requestTraining(businessId),
    onSuccess: (data) => queryClient.setQueryData([...businessKeys.forecast(businessId), 'trabajo'], data),
  })
  const state = job.data?.estado
  const running = state === 'pendiente' || state === 'ejecutando'
  return (
    <div className="row-between">
      <div aria-live="polite">
        {running ? (
          <span className="row"><span className="spinner" aria-hidden="true" />Actualizando predicciones con tus datos más recientes…</span>
        ) : state === 'completado' ? (
          <span className="text-secondary">Última actualización: {formatDateTime(job.data?.terminado_en)}</span>
        ) : state === 'fallido' ? (
          <span style={{ color: 'var(--color-danger)' }}>La última actualización no se completó{job.data?.error ? `: ${job.data.error}` : '.'}</span>
        ) : (
          <span className="text-secondary">Las predicciones aún no se han calculado con tus datos.</span>
        )}
        {mutation.error instanceof ApiError && <span className="field-error" role="alert"> {mutation.error.message}</span>}
      </div>
      <Button icon={<RefreshCw aria-hidden="true" />} loading={mutation.isPending} disabled={running} onClick={() => mutation.mutate()}>
        {running ? 'Actualización en curso' : 'Actualizar predicciones'}
      </Button>
    </div>
  )
}

function Detail({ item, horizon, unit }: { item: ForecastCatalogItem; horizon: Horizon; unit: HorizonUnit }) {
  const estimated = units(item.cantidad_estimada)
  const difference = item.stock_actual - estimated
  return (
    <div className="stack-sm">
      <p>
        Se estima que podrías vender <strong>{formatQuantity(estimated)} unidades</strong> en los próximos {horizon} días
        {unit === 'operativo' ? ' de apertura' : ''}. Hoy tienes {formatQuantity(item.stock_actual)}.
      </p>
      <p className="text-secondary">
        {difference >= 0
          ? `Si se vende lo estimado, quedarían ${formatQuantity(difference)} unidades.`
          : `Lo estimado supera tus existencias por ${formatQuantity(-difference)} unidades.`}
        {' '}Esto es una referencia, no una recomendación de compra: no considera tiempos de entrega, pedidos en camino ni mínimos del proveedor.
      </p>
      <details>
        <summary className="text-sm" style={{ cursor: 'pointer' }}>Detalles del cálculo</summary>
        <dl className="description-list" style={{ marginTop: 'var(--space-3)' }}>
          <div><dt>Método</dt><dd>{METHODS[item.metodo_usado] ?? item.metodo_usado}</dd></div>
          <div><dt>Días con información</dt><dd>{formatQuantity(item.observaciones)}</dd></div>
          <div>
            <dt>Error promedio en pruebas</dt>
            <dd>{item.error_promedio_diario === null ? 'Sin pruebas suficientes' : `±${item.error_promedio_diario} unidades por día`}</dd>
          </div>
        </dl>
        <p className="text-xs text-muted" style={{ marginTop: 'var(--space-2)' }}>
          El error se mide comparando estimaciones con ventas pasadas que el método no conocía.
        </p>
      </details>
    </div>
  )
}

export default function ForecastPage() {
  useDocumentTitle('Predicciones')
  const { businessId, basePath, isAdmin } = useBusiness()
  const [horizon, setHorizon] = useState<Horizon>('15')
  const [unit, setUnit] = useState<HorizonUnit>('calendario')
  const [selected, setSelected] = useState<number | null>(null)

  const readiness = useQuery({
    queryKey: [...businessKeys.forecast(businessId), 'estado'],
    queryFn: ({ signal }) => fetchReadiness(businessId, signal),
  })
  const catalog = useQuery({
    queryKey: [...businessKeys.forecast(businessId), 'catalogo', horizon, unit],
    queryFn: ({ signal }) => fetchCatalogForecast(businessId, horizon, unit, signal),
  })
  const rows = catalog.data?.resultados ?? []
  const selectedItem = rows.find((row) => row.producto_id === selected) ?? null
  const ready = readiness.data

  const exportCsv = () => downloadCsv(`predicciones_${todayISO()}.csv`,
    ['Producto', `Ventas estimadas (${horizon} días)`, 'Existencias', 'Historial', 'Situación'],
    rows.map((row) => [row.nombre, row.estado === 'ok' ? units(row.cantidad_estimada) : '', row.stock_actual,
      sufficiencyOf(row.suficiencia_historial).label, row.motivo ?? 'Con estimación']))

  return (
    <div className="page">
      <PageHeader title="Predicciones"
        description="Estimación de cuántas unidades podrías vender, calculada con tu historial de ventas. Es una referencia, no una orden de compra." />

      {isAdmin && <section className="card"><div className="card-body"><TrainingStatus businessId={businessId} /></div></section>}

      {ready && ready.motivos.length > 0 && (
        <Alert tone="warning" title="Para mejorar las predicciones">
          <ul>{ready.motivos.map((motivo) => <li key={motivo}>{motivo}</li>)}</ul>
          {isAdmin && (
            <div className="row" style={{ marginTop: 'var(--space-2)' }}>
              <Link to={`${basePath}/importaciones/calidad-datos`}>Revisar calidad de datos</Link>
              <Link to={`${basePath}/configuracion/horario`}>Configurar horario</Link>
            </div>
          )}
        </Alert>
      )}
      <Alert tone="neutral">
        Las ventas registradas pueden ser menores que la demanda real cuando un producto se quedó sin existencias.
        IntelliStock todavía no corrige ese efecto.
      </Alert>

      <section className="card" aria-labelledby="estimaciones-titulo">
        <div className="card-header">
          <h2 id="estimaciones-titulo">Estimación por producto</h2>
          <div className="row">
            <div className="segmented" role="group" aria-label="Periodo">
              {(['15', '30'] as Horizon[]).map((value) => (
                <button key={value} type="button" aria-pressed={horizon === value} onClick={() => setHorizon(value)}>
                  Próximos {value} días
                </button>
              ))}
            </div>
            <label className="checkbox">
              <input type="checkbox" checked={unit === 'operativo'} onChange={(event) => setUnit(event.target.checked ? 'operativo' : 'calendario')} />
              Contar solo días de apertura
            </label>
            <Button size="sm" icon={<Download aria-hidden="true" />} disabled={rows.length === 0} onClick={exportCsv}>Exportar</Button>
          </div>
        </div>
        {catalog.isPending ? <LoadingState label="Calculando estimaciones…" />
          : catalog.isError ? <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} />
            : rows.length === 0 ? (
              <EmptyState title="No hay productos activos" icon={<TrendingUp aria-hidden="true" />}>
                Registra productos y ventas para obtener estimaciones.
              </EmptyState>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <caption className="sr-only">Ventas estimadas por producto para los próximos {horizon} días</caption>
                  <thead>
                    <tr>
                      <th scope="col">Producto</th>
                      <th scope="col" className="num">Ventas estimadas</th>
                      <th scope="col" className="num">Existencias</th>
                      <th scope="col" className="hide-sm">Historial</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      const sufficiency = sufficiencyOf(row.suficiencia_historial)
                      const open = selected === row.producto_id
                      return (
                        <tr key={row.producto_id} className="is-clickable" onClick={() => setSelected(open ? null : row.producto_id)}>
                          <td>
                            <button type="button" className="cell-title" aria-expanded={open}
                              style={{ background: 'none', border: 0, padding: 0, textAlign: 'left' }}
                              onClick={(event) => { event.stopPropagation(); setSelected(open ? null : row.producto_id) }}>
                              {row.nombre}
                            </button>
                            {row.estado !== 'ok' && <span className="cell-sub">{row.motivo ?? 'Sin estimación'}</span>}
                          </td>
                          <td className="num">{row.estado === 'ok' ? `${formatQuantity(units(row.cantidad_estimada))} u.` : '—'}</td>
                          <td className="num">{formatQuantity(row.stock_actual)}</td>
                          <td className="hide-sm"><Badge tone={sufficiency.tone}>{sufficiency.label}</Badge></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
        {catalog.data && catalog.data.omitidos > 0 && (
          <p className="text-sm text-muted" style={{ padding: 'var(--space-3) var(--space-4)' }}>
            Se muestran {rows.length} de {catalog.data.total} productos activos.
          </p>
        )}
      </section>

      {selectedItem && (
        <section className="card" aria-labelledby="detalle-prediccion" aria-live="polite">
          <div className="card-header">
            <h2 id="detalle-prediccion">{selectedItem.nombre}</h2>
            <Badge tone={sufficiencyOf(selectedItem.suficiencia_historial).tone}>{sufficiencyOf(selectedItem.suficiencia_historial).label}</Badge>
          </div>
          <div className="card-body">
            {selectedItem.estado === 'ok'
              ? <Detail item={selectedItem} horizon={horizon} unit={unit} />
              : <p>{selectedItem.motivo ?? 'Todavía no hay información suficiente para estimar este producto.'}</p>}
            <p className="text-xs text-muted" style={{ marginTop: 'var(--space-3)' }}>{sufficiencyOf(selectedItem.suficiencia_historial).help}</p>
          </div>
        </section>
      )}
    </div>
  )
}
