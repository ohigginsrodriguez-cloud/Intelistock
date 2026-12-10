import { Link } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CalendarClock, PackageX, Plus, RefreshCw, TrendingDown, Upload } from 'lucide-react'
import { api } from '@/shared/api/client'
import { businessKeys } from '@/shared/api/keys'
import type { AttentionType, DashboardData } from '@/shared/api/types'
import { useBusiness } from '@/shared/context/business'
import { Button, ButtonLink } from '@/shared/components/ui/Button'
import { MetricCard, PageHeader } from '@/shared/components/ui/Display'
import { ErrorState } from '@/shared/components/feedback/States'
import { formatDateTime, formatQuantity } from '@/shared/lib/format'
import { formatMoney } from '@/shared/lib/money'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { SalesTrend } from './SalesTrend'

const fetchDashboard = (businessId: number, signal?: AbortSignal) =>
  api<DashboardData>(`/negocios/${businessId}/tablero`, { signal })

const ATTENTION: Record<AttentionType, { icon: React.ReactNode; action: string; path: string; adminOnly?: boolean }> = {
  sin_stock: { icon: <PackageX aria-hidden="true" />, action: 'Ver productos', path: 'inventario?existencias=sin_stock' },
  horario_sin_configurar: { icon: <CalendarClock aria-hidden="true" />, action: 'Configurar horario', path: 'configuracion/horario', adminOnly: true },
  prediccion_fallida: { icon: <TrendingDown aria-hidden="true" />, action: 'Ver predicciones', path: 'predicciones' },
  sin_historial: { icon: <Upload aria-hidden="true" />, action: 'Importar historial', path: 'importaciones/nueva', adminOnly: true },
}

export default function DashboardPage() {
  const { business, businessId, basePath, isAdmin } = useBusiness()
  useDocumentTitle('Inicio', business.nombre)
  const dashboard = useQuery({
    queryKey: businessKeys.dashboard(businessId),
    queryFn: ({ signal }) => fetchDashboard(businessId, signal),
    refetchInterval: 60_000,
  })
  const data = dashboard.data
  const loading = dashboard.isPending
  const attention = (data?.atencion ?? []).filter((item) => isAdmin || !ATTENTION[item.tipo].adminOnly)

  return (
    <div className="page">
      <PageHeader
        title={business.nombre}
        description="Cómo va el negocio hoy y qué necesita tu atención."
        actions={<ButtonLink to={`${basePath}/ventas/nueva`} variant="primary" size="lg" icon={<Plus aria-hidden="true" />}>Nueva venta</ButtonLink>}
      />

      {dashboard.isError && !data ? <div className="card"><ErrorState error={dashboard.error} onRetry={() => void dashboard.refetch()} /></div> : (
        <>
          <section aria-labelledby="hoy-titulo" className="stack">
            <div className="section-header">
              <h2 id="hoy-titulo">Hoy</h2>
              <span className="text-xs text-muted row" aria-live="polite">
                {dashboard.isFetching && <span className="spinner" aria-hidden="true" />}
                {dashboard.dataUpdatedAt ? `Actualizado ${formatDateTime(new Date(dashboard.dataUpdatedAt).toISOString())}` : null}
                <Button size="sm" variant="ghost" icon={<RefreshCw aria-hidden="true" />} disabled={dashboard.isFetching}
                  onClick={() => void dashboard.refetch()}>Actualizar</Button>
              </span>
            </div>
            <div className="metric-grid">
              <MetricCard label="Ventas de hoy" loading={loading} value={formatMoney(data?.hoy.ventas_total)}
                hint={data && data.hoy.tickets === 0 && Number(data.hoy.ventas_total) > 0
                  ? 'Ventas importadas o capturadas; aún no hay tickets de caja hoy'
                  : 'Ventas vigentes; no incluye anuladas'} />
              <MetricCard label="Tickets de hoy" loading={loading} value={formatQuantity(data?.hoy.tickets)}
                hint="Ventas registradas en caja" />
              <MetricCard label="Ticket promedio" loading={loading}
                value={data?.hoy.ticket_promedio ? formatMoney(data.hoy.ticket_promedio) : '—'}
                hint={data?.hoy.ticket_promedio ? 'Solo tickets de caja' : 'Aparece al registrar el primer ticket del día'} />
              <MetricCard label="Valor de inventario a precio de venta" loading={loading}
                value={formatMoney(data?.inventario.valor_venta_potencial)}
                hint="Existencias × precio de venta. No es costo ni ganancia." />
            </div>
          </section>

          {attention.length > 0 && (
            <section className="card" aria-labelledby="atencion-titulo">
              <div className="card-header"><h2 id="atencion-titulo">Requiere atención</h2></div>
              <ul className="card-body stack" style={{ margin: 0, listStyle: 'none' }}>
                {attention.map((item) => {
                  const meta = ATTENTION[item.tipo]
                  return (
                    <li key={item.tipo} className="row-between">
                      <span className="row" style={{ flexWrap: 'nowrap' }}>
                        <span style={{ color: 'var(--color-warning)', display: 'inline-flex' }}>{meta.icon ?? <AlertTriangle aria-hidden="true" />}</span>
                        {item.mensaje}
                      </span>
                      <ButtonLink size="sm" to={`${basePath}/${meta.path}`}>{meta.action}</ButtonLink>
                    </li>
                  )
                })}
              </ul>
            </section>
          )}

          <div className="split-even">
            <section className="card" aria-labelledby="tendencia-titulo">
              <div className="card-header">
                <h2 id="tendencia-titulo">Últimos 30 días</h2>
                <Link to={`${basePath}/ventas`}>Ver ventas</Link>
              </div>
              <div className="card-body stack">
                <div className="row" style={{ gap: 'var(--space-8)' }}>
                  <div>
                    <div className="metric-label">Ingresos</div>
                    <div className="metric-value">{loading ? '…' : formatMoney(data?.periodo.ventas_total)}</div>
                  </div>
                  <div>
                    <div className="metric-label">Tickets</div>
                    <div className="metric-value">{loading ? '…' : formatQuantity(data?.periodo.tickets)}</div>
                  </div>
                </div>
                {data && <SalesTrend series={data.periodo.serie} />}
                <p className="text-xs text-muted">Los ingresos incluyen historial importado; los tickets cuentan solo ventas de caja.</p>
              </div>
            </section>
            <section className="card" aria-labelledby="inventario-titulo">
              <div className="card-header">
                <h2 id="inventario-titulo">Inventario</h2>
                <Link to={`${basePath}/inventario`}>Ver inventario</Link>
              </div>
              <div className="card-body">
                <dl className="description-list">
                  <div><dt>Productos activos</dt><dd className="tabular">{loading ? '…' : formatQuantity(data?.inventario.productos_activos)}</dd></div>
                  <div><dt>Sin existencias</dt><dd className="tabular">{loading ? '…' : formatQuantity(data?.inventario.productos_sin_stock)}</dd></div>
                  <div><dt>Unidades disponibles</dt><dd className="tabular">{loading ? '…' : formatQuantity(data?.inventario.unidades)}</dd></div>
                </dl>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  )
}
