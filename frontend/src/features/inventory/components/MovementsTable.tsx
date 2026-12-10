import { Link } from 'react-router'
import { ArrowDownLeft, ArrowUpRight, RotateCcw, Scale } from 'lucide-react'
import type { Movement, MovementType } from '@/shared/api/types'
import { useBusiness } from '@/shared/context/business'
import { formatDateTime, formatQuantity } from '@/shared/lib/format'
import { SkeletonRows } from '@/shared/components/feedback/States'

const MOVEMENT_LABELS: Record<MovementType, { label: string; icon: React.ReactNode }> = {
  entrada: { label: 'Entrada', icon: <ArrowDownLeft aria-hidden="true" width={16} height={16} /> },
  salida: { label: 'Venta', icon: <ArrowUpRight aria-hidden="true" width={16} height={16} /> },
  ajuste: { label: 'Ajuste', icon: <Scale aria-hidden="true" width={16} height={16} /> },
  reversion_venta: { label: 'Anulación de venta', icon: <RotateCcw aria-hidden="true" width={16} height={16} /> },
}

function Variation({ value }: { value: number | null }) {
  if (value === null) return <span className="text-muted">—</span>
  const sign = value > 0 ? '+' : value < 0 ? '−' : ''
  // El signo y el texto comunican la dirección; el color solo refuerza.
  return (
    <span className="tabular" style={{ color: value > 0 ? 'var(--color-success)' : value < 0 ? 'var(--color-danger)' : undefined, fontWeight: 600 }}>
      {sign}{formatQuantity(Math.abs(value))}
    </span>
  )
}

export function MovementsTable({ movements, loading, showProduct = true }: {
  movements: Movement[]
  loading?: boolean
  showProduct?: boolean
}) {
  const { basePath } = useBusiness()
  const columns = showProduct ? 6 : 5
  return (
    <div className="table-wrap">
      <table className="table">
        <caption className="sr-only">Movimientos de inventario, del más reciente al más antiguo</caption>
        <thead>
          <tr>
            <th scope="col">Fecha</th>
            {showProduct && <th scope="col">Producto</th>}
            <th scope="col">Movimiento</th>
            <th scope="col" className="num">Cambio</th>
            <th scope="col" className="num hide-sm">Existencias</th>
            <th scope="col" className="hide-sm">Detalle</th>
          </tr>
        </thead>
        {loading ? <SkeletonRows columns={columns} /> : (
          <tbody>
            {movements.map((movement) => {
              const type = MOVEMENT_LABELS[movement.tipo_movimiento]
              return (
                <tr key={movement.movimiento_id}>
                  <td className="nowrap">{formatDateTime(movement.fecha_hora)}</td>
                  {showProduct && (
                    <td>
                      {movement.producto_id
                        ? <Link className="cell-title" to={`${basePath}/inventario/productos/${movement.producto_id}`}>{movement.nombre_producto ?? 'Producto'}</Link>
                        : '—'}
                    </td>
                  )}
                  <td><span className="row" style={{ gap: 6, flexWrap: 'nowrap' }}>{type.icon}{type.label}</span></td>
                  <td className="num"><Variation value={movement.variacion} /></td>
                  <td className="num hide-sm">
                    {movement.saldo_anterior !== null && movement.saldo_resultante !== null
                      ? `${formatQuantity(movement.saldo_anterior)} → ${formatQuantity(movement.saldo_resultante)}`
                      : '—'}
                  </td>
                  <td className="hide-sm">
                    {movement.referencia_venta_id
                      ? <Link to={`${basePath}/ventas/${movement.referencia_venta_id}`}>Venta #{movement.referencia_venta_id}</Link>
                      : movement.motivo ?? <span className="text-muted">Alta del producto</span>}
                    {movement.usuario_nombre && <span className="cell-sub">Por {movement.usuario_nombre}</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        )}
      </table>
    </div>
  )
}
