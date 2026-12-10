import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { PackagePlus, Pencil, Scale, SearchX } from 'lucide-react'
import { ApiError } from '@/shared/api/client'
import { businessKeys } from '@/shared/api/keys'
import { useBusiness } from '@/shared/context/business'
import { Button, ButtonLink } from '@/shared/components/ui/Button'
import { Badge, PageHeader } from '@/shared/components/ui/Display'
import { Alert, EmptyState, ErrorState, LoadingState } from '@/shared/components/feedback/States'
import { formatDate, formatDateTime, formatQuantity } from '@/shared/lib/format'
import { formatMoney } from '@/shared/lib/money'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { listSales } from '@/features/sales/api'
import { getProduct, listMovements } from '../api'
import { MovementsTable } from '../components/MovementsTable'
import { DeactivateDialog, ProductFormDialog, StockDialog } from '../components/ProductDialogs'

type Action = 'editar' | 'entrada' | 'ajuste' | 'baja' | null

export default function ProductDetailPage() {
  const params = useParams()
  const productId = Number(params.productId)
  const { businessId, basePath, isAdmin } = useBusiness()
  const [action, setAction] = useState<Action>(null)

  const product = useQuery({
    queryKey: businessKeys.product(businessId, productId),
    queryFn: ({ signal }) => getProduct(productId, signal),
    enabled: Number.isInteger(productId),
  })
  const movements = useQuery({
    queryKey: [...businessKeys.movements(businessId), 'producto', productId],
    queryFn: ({ signal }) => listMovements(businessId, { producto_id: String(productId) }, 0, 10, signal),
    enabled: product.isSuccess,
  })
  const sales = useQuery({
    queryKey: [...businessKeys.sales(businessId), 'producto', productId],
    queryFn: ({ signal }) => listSales(businessId, { producto_id: String(productId) }, 0, 5, signal),
    enabled: product.isSuccess,
  })
  useDocumentTitle(product.data?.nombre ?? 'Producto', 'Inventario')

  const notFound = !Number.isInteger(productId)
    || (product.error instanceof ApiError && product.error.kind === 'not_found')
    || (product.data && product.data.negocio_id !== businessId)
  if (notFound) {
    return (
      <div className="page page-narrow"><div className="card">
        <EmptyState title="No encontramos este producto" icon={<SearchX aria-hidden="true" />}
          action={<ButtonLink to={`${basePath}/inventario`} variant="primary">Ir al inventario</ButtonLink>}>
          Puede que el enlace sea incorrecto o que pertenezca a otro negocio.
        </EmptyState>
      </div></div>
    )
  }
  if (product.isPending) return <div className="page"><LoadingState label="Cargando producto…" /></div>
  if (product.isError) return <div className="page"><ErrorState error={product.error} onRetry={() => void product.refetch()} /></div>
  const data = product.data
  const close = () => setAction(null)

  return (
    <div className="page">
      <PageHeader
        title={data.nombre}
        description={data.sku ? `SKU ${data.sku}` : 'Sin SKU registrado'}
        actions={isAdmin && (
          <>
            <Button icon={<Pencil aria-hidden="true" />} onClick={() => setAction('editar')}>Editar</Button>
            <Button icon={<Scale aria-hidden="true" />} onClick={() => setAction('ajuste')}>Ajustar existencias</Button>
            {data.activo && <Button variant="primary" icon={<PackagePlus aria-hidden="true" />} onClick={() => setAction('entrada')}>Registrar entrada</Button>}
          </>
        )}
      />

      {!data.activo && (
        <Alert tone="neutral" title={`Dado de baja el ${formatDateTime(data.dado_baja_en)}`}>
          Motivo: {data.motivo_baja}. No se puede vender ni recibir entradas; su historial se conserva.
        </Alert>
      )}

      <div className="metric-grid">
        <div className="metric">
          <div className="metric-label">Existencias</div>
          <div className="metric-value">{formatQuantity(data.stock_actual)}</div>
          <div className="metric-hint">{data.stock_actual === 0 ? 'Sin existencias para vender' : 'unidades disponibles'}</div>
        </div>
        <div className="metric">
          <div className="metric-label">Precio de venta</div>
          <div className="metric-value">{formatMoney(data.precio_unitario)}</div>
          <div className="metric-hint">Se aplica a las ventas nuevas</div>
        </div>
        <div className="metric">
          <div className="metric-label">Estado</div>
          <div className="metric-value" style={{ fontSize: 'var(--text-lg)', paddingTop: 6 }}>
            {data.activo ? <Badge tone="success">Activo</Badge> : <Badge>Dado de baja</Badge>}
          </div>
        </div>
      </div>

      <section className="card" aria-labelledby="mov-titulo">
        <div className="card-header">
          <h2 id="mov-titulo">Movimientos recientes</h2>
          <Link to={`${basePath}/inventario/movimientos`}>Ver todos</Link>
        </div>
        {movements.isError ? <ErrorState error={movements.error} onRetry={() => void movements.refetch()} />
          : movements.data?.total === 0 ? <EmptyState title="Sin movimientos">Las entradas, ventas y ajustes de este producto aparecerán aquí.</EmptyState>
            : <MovementsTable movements={movements.data?.items ?? []} loading={movements.isPending} showProduct={false} />}
      </section>

      <section className="card" aria-labelledby="ventas-titulo">
        <div className="card-header"><h2 id="ventas-titulo">Ventas recientes con este producto</h2></div>
        {sales.isError ? <ErrorState error={sales.error} onRetry={() => void sales.refetch()} />
          : sales.data?.total === 0 ? <EmptyState title="Sin ventas registradas" />
            : (
              <div className="table-wrap">
                <table className="table">
                  <thead><tr><th scope="col">Folio</th><th scope="col">Fecha</th><th scope="col" className="num">Total del ticket</th></tr></thead>
                  <tbody>
                    {sales.data?.items.map((sale) => (
                      <tr key={sale.venta_id}>
                        <td><Link className="cell-title" to={`${basePath}/ventas/${sale.venta_id}`}>#{sale.venta_id}</Link></td>
                        <td>{formatDate(sale.fecha_local)}{sale.estado === 'anulada' && <> · <Badge tone="danger">Anulada</Badge></>}</td>
                        <td className="num">{formatMoney(sale.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
      </section>

      {action === 'editar' && <ProductFormDialog product={data} open onClose={close} />}
      {(action === 'entrada' || action === 'ajuste') && <StockDialog product={data} mode={action} open onClose={close} />}
      {action === 'baja' && <DeactivateDialog product={data} open onClose={close} />}
      {isAdmin && data.activo && (
        <div><Button variant="danger-ghost" onClick={() => setAction('baja')}>Dar de baja este producto</Button></div>
      )}
    </div>
  )
}
