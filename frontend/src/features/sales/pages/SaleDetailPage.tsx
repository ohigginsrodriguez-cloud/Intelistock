import { useRef, useState } from 'react'
import { Link, useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Ban, Printer } from 'lucide-react'
import { ApiError, newIdempotencyKey } from '@/shared/api/client'
import { businessKeys } from '@/shared/api/keys'
import { useBusiness } from '@/shared/context/business'
import { Button, ButtonLink } from '@/shared/components/ui/Button'
import { Dialog } from '@/shared/components/ui/Dialog'
import { Badge, PageHeader } from '@/shared/components/ui/Display'
import { Field } from '@/shared/components/forms/Field'
import { Alert, ErrorState, LoadingState } from '@/shared/components/feedback/States'
import { useToast } from '@/shared/context/toast'
import { formatDate, formatDateTime, formatQuantity } from '@/shared/lib/format'
import { formatMoney } from '@/shared/lib/money'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { NotFoundState } from '../components/NotFoundState'
import { cancelSale, getSale } from '../api'
import { ORIGIN_HELP, originLabel, statusBadge } from '../labels'

function CancelSaleDialog({ saleId, total, open, onClose }: { saleId: number; total: string | null; open: boolean; onClose: () => void }) {
  const { businessId } = useBusiness()
  const queryClient = useQueryClient()
  const toast = useToast()
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const keyRef = useRef(newIdempotencyKey())
  const mutation = useMutation({
    mutationFn: () => cancelSale(saleId, reason.trim(), keyRef.current),
    onSuccess: () => {
      toast.success(`Venta #${saleId} anulada`, 'Las existencias se restauraron.')
      void queryClient.invalidateQueries({ queryKey: businessKeys.all(businessId) })
      onClose()
    },
  })
  const error = touched && !reason.trim() ? 'Escribe el motivo de la anulación.' : null
  const close = () => {
    if (mutation.isPending) return
    setReason('')
    setTouched(false)
    keyRef.current = newIdempotencyKey()
    mutation.reset()
    onClose()
  }
  return (
    <Dialog
      open={open}
      title={`Anular venta #${saleId}`}
      description="La venta deja de contar como ingreso y los productos vuelven al inventario. Esta acción no se puede deshacer."
      onClose={close}
      busy={mutation.isPending}
      footer={(
        <>
          <Button onClick={close} disabled={mutation.isPending}>Cancelar</Button>
          <Button variant="danger" loading={mutation.isPending}
            onClick={() => { setTouched(true); if (reason.trim()) mutation.mutate() }}>
            Anular venta por {formatMoney(total)}
          </Button>
        </>
      )}
    >
      <Field label="Motivo" required hint="Quedará registrado en la bitácora del negocio." error={error}>
        {(control) => <textarea {...control} className="textarea" maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />}
      </Field>
      {mutation.error instanceof ApiError && <Alert tone="danger" live="assertive">{mutation.error.message}</Alert>}
    </Dialog>
  )
}

export default function SaleDetailPage() {
  const params = useParams()
  const saleId = Number(params.saleId)
  const { businessId, basePath, isAdmin } = useBusiness()
  const [cancelling, setCancelling] = useState(false)
  useDocumentTitle(`Venta #${saleId}`)
  const sale = useQuery({
    queryKey: businessKeys.sale(businessId, saleId),
    queryFn: ({ signal }) => getSale(saleId, signal),
    enabled: Number.isInteger(saleId),
  })

  if (!Number.isInteger(saleId)) return <NotFoundState />
  if (sale.isPending) return <div className="page"><LoadingState label="Cargando venta…" /></div>
  if (sale.isError) {
    if (sale.error instanceof ApiError && sale.error.kind === 'not_found') return <NotFoundState />
    return <div className="page"><ErrorState error={sale.error} onRetry={() => void sale.refetch()} /></div>
  }
  const data = sale.data
  if (data.negocio_id !== businessId) return <NotFoundState />
  const status = statusBadge(data)
  const canCancel = isAdmin && data.tipo_venta === 'actual' && data.estado === 'vigente'

  return (
    <div className="page page-narrow">
      <PageHeader
        title={<>Venta #{data.venta_id} <Badge tone={status.tone}>{status.label}</Badge></>}
        description={data.origen ? ORIGIN_HELP[data.origen] : undefined}
        actions={(
          <>
            <Button icon={<Printer aria-hidden="true" />} onClick={() => window.print()} className="no-print">Imprimir</Button>
            {canCancel && <Button variant="danger-ghost" icon={<Ban aria-hidden="true" />} onClick={() => setCancelling(true)} className="no-print">Anular venta</Button>}
          </>
        )}
      />

      {data.estado === 'anulada' && (
        <Alert tone="danger" title={`Anulada el ${formatDateTime(data.anulada_en)}${data.anulada_por_nombre ? ` por ${data.anulada_por_nombre}` : ''}`}>
          Motivo: {data.motivo_anulacion}
        </Alert>
      )}

      <section className="card">
        <div className="card-body">
          <dl className="description-list">
            <div><dt>Fecha</dt><dd>{data.tipo_venta === 'actual' ? formatDateTime(data.fecha_hora) : formatDate(data.fecha_local)}</dd></div>
            <div><dt>Tipo</dt><dd>{originLabel(data)}</dd></div>
            <div><dt>Registró</dt><dd>{data.registrada_por_nombre ?? 'Sin dato'}</dd></div>
            <div><dt>Unidades</dt><dd className="tabular">{formatQuantity(data.unidades)}</dd></div>
            {data.importacion_id && isAdmin && (
              <div><dt>Importación</dt><dd><Link to={`${basePath}/importaciones/${data.importacion_id}`}>Ver importación</Link></dd></div>
            )}
          </dl>
        </div>
      </section>

      <section className="card" aria-labelledby="lineas-titulo">
        <div className="card-header"><h2 id="lineas-titulo">Productos</h2></div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Producto</th>
                <th scope="col" className="num">Cantidad</th>
                <th scope="col" className="num">Precio unitario</th>
                <th scope="col" className="num">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {data.detalles.map((line) => (
                <tr key={line.producto_id}>
                  <td>
                    <Link className="cell-title" to={`${basePath}/inventario/productos/${line.producto_id}`}>
                      {line.nombre_producto ?? 'Producto'}
                    </Link>
                    {line.sku && <span className="cell-sub">SKU {line.sku}</span>}
                  </td>
                  <td className="num">{formatQuantity(line.cantidad)}</td>
                  <td className="num">{formatMoney(line.precio_unitario_venta)}</td>
                  <td className="num">{formatMoney(line.subtotal)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row" colSpan={3} className="num" style={{ padding: 'var(--space-3) var(--space-4)' }}>Total</th>
                <td className="num" style={{ fontWeight: 600, fontSize: 'var(--text-md)' }}>{formatMoney(data.total)}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </section>
      <div className="no-print"><ButtonLink to={`${basePath}/ventas`} variant="ghost">Volver al historial</ButtonLink></div>
      {canCancel && <CancelSaleDialog saleId={data.venta_id} total={data.total} open={cancelling} onClose={() => setCancelling(false)} />}
    </div>
  )
}
