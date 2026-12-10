import { useEffect, useRef, useState } from 'react'
import { useBlocker } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { History, Trash2 } from 'lucide-react'
import { ApiError, newIdempotencyKey } from '@/shared/api/client'
import { businessKeys } from '@/shared/api/keys'
import type { Product, RegisteredSale } from '@/shared/api/types'
import { useBusiness } from '@/shared/context/business'
import { Button, ButtonLink, IconButton } from '@/shared/components/ui/Button'
import { PageHeader } from '@/shared/components/ui/Display'
import { ConfirmDialog } from '@/shared/components/ui/ConfirmDialog'
import { Field } from '@/shared/components/forms/Field'
import { Alert, EmptyState } from '@/shared/components/feedback/States'
import { formatCents, formatMoney, multiplyCents, toCents } from '@/shared/lib/money'
import { formatDate, todayISO } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { ProductPicker } from '@/features/inventory'
import { registerHistoricalSale } from '../api'
import { parseQuantity } from '../model/cart'

interface Line {
  lineId: string
  productId: number
  name: string
  quantity: string
  price: string
}

function lineProblem(line: Line): string | null {
  const quantity = parseQuantity(line.quantity)
  if (quantity === null || quantity < 1) return 'Cantidad entera mayor que cero.'
  const cents = toCents(line.price)
  if (cents === null || cents < 0) return 'Precio válido con hasta dos decimales.'
  return null
}

/**
 * Transcribe un ticket de un día pasado (p. ej., desde una libreta). Conserva
 * el precio de ese día y **no** modifica las existencias actuales.
 */
export default function HistoricalSalePage() {
  useDocumentTitle('Captura histórica')
  const { businessId, basePath } = useBusiness()
  const queryClient = useQueryClient()
  const today = todayISO()
  const [date, setDate] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [touched, setTouched] = useState(false)
  const [completed, setCompleted] = useState<RegisteredSale | null>(null)
  const nextId = useRef(1)
  const keyRef = useRef<string | null>(null)

  const touch = () => { keyRef.current = null; setCompleted(null) }
  const add = (product: Product) => {
    touch()
    setLines((current) => current.some((line) => line.productId === product.producto_id)
      ? current.map((line) => line.productId === product.producto_id
        ? { ...line, quantity: String((parseQuantity(line.quantity) ?? 0) + 1) } : line)
      : [...current, {
        lineId: `h-${nextId.current++}`, productId: product.producto_id, name: product.nombre,
        quantity: '1', price: product.precio_unitario,
      }])
  }
  const update = (lineId: string, patch: Partial<Line>) => {
    touch()
    setLines((current) => current.map((line) => line.lineId === lineId ? { ...line, ...patch } : line))
  }

  const dateError = !date ? 'Elige la fecha de la venta.' : date > today ? 'La fecha no puede ser futura.' : null
  const valid = !dateError && lines.length > 0 && lines.every((line) => lineProblem(line) === null)
  const total = lines.reduce((sum, line) => {
    const quantity = parseQuantity(line.quantity)
    const cents = toCents(line.price)
    return quantity && cents !== null ? sum + multiplyCents(cents, quantity) : sum
  }, 0)

  const mutation = useMutation({
    mutationFn: () => {
      keyRef.current ??= newIdempotencyKey()
      return registerHistoricalSale(businessId, date, lines.map((line) => ({
        producto_id: line.productId,
        cantidad: parseQuantity(line.quantity) ?? 0,
        precio_unitario: line.price.trim().replace(',', '.'),
      })), keyRef.current)
    },
    onSuccess: (sale) => {
      keyRef.current = null
      setCompleted(sale)
      setLines([])
      setTouched(false)
      void queryClient.invalidateQueries({ queryKey: businessKeys.sales(businessId) })
      void queryClient.invalidateQueries({ queryKey: businessKeys.dashboard(businessId) })
    },
    onError: (error) => {
      if (!(error instanceof ApiError) || !error.resultadoIncierto) keyRef.current = null
    },
  })
  const error = mutation.error instanceof ApiError ? mutation.error : null

  // Protege un ticket capturado a medias.
  const dirty = lines.length > 0 && !mutation.isPending
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!dirty) return undefined
    const onBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  return (
    <div className="page page-narrow">
      <PageHeader title="Captura histórica"
        description="Registra un ticket de un día pasado con los precios de ese día. No modifica las existencias actuales." />

      {completed && (
        <Alert tone="success" live="polite" title={`Ticket histórico #${completed.venta_id} guardado (${formatMoney(completed.total)})`}
          actions={<ButtonLink size="sm" to={`${basePath}/ventas/${completed.venta_id}`}>Ver detalle</ButtonLink>}>
          Puedes capturar otro ticket del mismo día o cambiar la fecha.
        </Alert>
      )}

      <section className="card">
        <form className="card-body stack" noValidate onSubmit={(event) => {
          event.preventDefault()
          setTouched(true)
          if (valid && !mutation.isPending) mutation.mutate()
        }}>
          <Field label="Fecha de la venta" required error={touched ? dateError : null} hint={date ? formatDate(date, 'long') : undefined}>
            {(control) => <input {...control} type="date" className="input" style={{ maxWidth: 220 }} max={today}
              value={date} onChange={(event) => { touch(); setDate(event.target.value) }} />}
          </Field>
          <Field label="Agregar producto" hint="Incluye productos dados de baja y sin existencias.">
            {(control) => <ProductPicker id={control.id} businessId={businessId} onSelect={add} allowOutOfStock includeInactive label="Buscar producto del ticket" />}
          </Field>

          {lines.length === 0 ? (
            <EmptyState title="Sin productos" icon={<History aria-hidden="true" />}>Agrega los productos que aparecen en el ticket.</EmptyState>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Producto</th>
                    <th scope="col">Cantidad</th>
                    <th scope="col">Precio de ese día</th>
                    <th scope="col"><span className="sr-only">Quitar</span></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((line) => {
                    const problem = touched ? lineProblem(line) : null
                    return (
                      <tr key={line.lineId}>
                        <td>
                          <span className="cell-title">{line.name}</span>
                          {problem && <span className="field-error">{problem}</span>}
                        </td>
                        <td>
                          <input className="input input-sm tabular" inputMode="numeric" style={{ width: 80 }}
                            aria-label={`Cantidad de ${line.name}`} value={line.quantity}
                            onChange={(event) => update(line.lineId, { quantity: event.target.value })} />
                        </td>
                        <td>
                          <input className="input input-sm tabular" inputMode="decimal" style={{ width: 110 }}
                            aria-label={`Precio de ${line.name}`} value={line.price}
                            onChange={(event) => update(line.lineId, { price: event.target.value })} />
                        </td>
                        <td className="actions">
                          <IconButton small label={`Quitar ${line.name}`} onClick={() => { touch(); setLines((current) => current.filter((item) => item.lineId !== line.lineId)) }}>
                            <Trash2 aria-hidden="true" />
                          </IconButton>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}

          <div className="row-between">
            <span className="text-secondary">Total del ticket</span>
            <strong className="tabular" style={{ fontSize: 'var(--text-xl)' }}>{formatCents(total)}</strong>
          </div>
          {error && (
            <Alert tone={error.resultadoIncierto ? 'warning' : 'danger'} live="assertive">
              {error.resultadoIncierto ? 'No sabemos si se guardó. Reintenta: no se duplicará.' : error.message}
            </Alert>
          )}
          <div className="form-actions">
            <ButtonLink to={`${basePath}/ventas`} variant="ghost">Cancelar</ButtonLink>
            <Button type="submit" variant="primary" loading={mutation.isPending} disabled={lines.length === 0}>Guardar ticket histórico</Button>
          </div>
        </form>
      </section>
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="¿Salir sin guardar el ticket histórico?"
        description="Los productos capturados se perderán."
        confirmLabel="Salir sin guardar"
        tone="danger"
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      />
    </div>
  )
}
