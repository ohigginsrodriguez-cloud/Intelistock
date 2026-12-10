import { useId, useState } from 'react'
import type { DashboardData } from '@/shared/api/types'
import { formatCents, toCents } from '@/shared/lib/money'
import { formatDate } from '@/shared/lib/format'

type Point = DashboardData['periodo']['serie'][number]

function describe(point: Point): { kind: 'ventas' | 'cero' | 'cerrado' | 'desconocido'; text: string } {
  if (point.con_ventas) return { kind: 'ventas', text: formatCents(toCents(point.total) ?? 0) }
  if (point.estado_calendario === 'cerrado') return { kind: 'cerrado', text: 'Cerrado' }
  if (point.estado_calendario === 'sin_configurar' || point.estado_calendario === 'sin_dato') {
    return { kind: 'desconocido', text: 'Sin información' }
  }
  return { kind: 'cero', text: 'Abierto, sin ventas registradas' }
}

/**
 * Barras de ingresos por día. Distingue días con ventas, días abiertos sin
 * ventas, días cerrados y días sin información, con texto y patrón (no solo
 * color). Incluye una tabla equivalente para lectores de pantalla.
 */
export function SalesTrend({ series }: { series: Point[] }) {
  const tableId = useId()
  const [showTable, setShowTable] = useState(false)
  const max = Math.max(1, ...series.map((point) => toCents(point.total) ?? 0))
  const withSales = series.filter((point) => point.con_ventas).length
  const summary = `${withSales} de ${series.length} días con ventas registradas.`

  return (
    <figure className="stack-sm" style={{ margin: 0 }}>
      <div className="bar-chart" role="img" aria-label={`Ingresos por día de los últimos ${series.length} días. ${summary}`}>
        {series.map((point) => {
          const info = describe(point)
          const cents = toCents(point.total) ?? 0
          const height = info.kind === 'ventas' ? Math.max(4, (cents / max) * 100) : 4
          return (
            <div key={point.fecha} className={`bar is-${info.kind === 'ventas' ? 'sales' : info.kind === 'cero' ? 'zero' : info.kind === 'cerrado' ? 'closed' : 'unknown'}`}
              title={`${formatDate(point.fecha)}: ${info.text}`}>
              <div className="bar-fill" style={{ height: `${height}%` }} />
            </div>
          )
        })}
      </div>
      <div className="chart-axis" aria-hidden="true">
        <span>{formatDate(series[0]?.fecha, 'dayMonth')}</span>
        <span>{formatDate(series[series.length - 1]?.fecha, 'dayMonth')}</span>
      </div>
      <figcaption className="row-between">
        <div className="legend">
          <span className="legend-item"><span className="legend-swatch" />Con ventas</span>
          <span className="legend-item"><span className="legend-swatch is-zero" />Abierto sin ventas</span>
          <span className="legend-item"><span className="legend-swatch is-closed" />Cerrado</span>
          <span className="legend-item"><span className="legend-swatch is-unknown" />Sin información</span>
        </div>
        <button type="button" className="btn btn-ghost btn-sm" aria-expanded={showTable} aria-controls={tableId}
          onClick={() => setShowTable((value) => !value)}>
          {showTable ? 'Ocultar tabla' : 'Ver como tabla'}
        </button>
      </figcaption>
      {showTable && (
        <div className="table-wrap" id={tableId}>
          <table className="table">
            <caption className="sr-only">Ingresos por día</caption>
            <thead><tr><th scope="col">Fecha</th><th scope="col">Situación</th></tr></thead>
            <tbody>
              {series.map((point) => (
                <tr key={point.fecha}><td>{formatDate(point.fecha)}</td><td>{describe(point).text}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </figure>
  )
}
