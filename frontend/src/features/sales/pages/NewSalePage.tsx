import { useCallback, useEffect, useReducer, useState } from 'react'
import { Link, useBlocker } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { Minus, Plus, ShoppingCart, Trash2 } from 'lucide-react'
import { businessKeys } from '@/shared/api/keys'
import { useBusiness } from '@/shared/context/business'
import { useSession } from '@/shared/context/auth'
import { Button, ButtonLink, IconButton } from '@/shared/components/ui/Button'
import { ConfirmDialog } from '@/shared/components/ui/ConfirmDialog'
import { PageHeader } from '@/shared/components/ui/Display'
import { Alert, EmptyState } from '@/shared/components/feedback/States'
import { formatCents, formatMoney, toCents, multiplyCents } from '@/shared/lib/money'
import { plural } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { ProductPicker } from '@/features/inventory'
import { linesFromCart, useSaleSubmission } from '../hooks/useSaleSubmission'
import {
  cartIsValid, cartReducer, cartTotal, cartUnits, emptyCart, lineError, lineSubtotal, parseQuantity,
} from '../model/cart'
import type { PendingSale } from '../model/pendingSale'

const pendingTotal = (pending: PendingSale) => pending.lines.reduce(
  (sum, line) => sum + multiplyCents(toCents(line.precio_unitario_esperado) ?? 0, line.cantidad), 0,
)

export default function NewSalePage() {
  useDocumentTitle('Nueva venta')
  const { businessId, basePath, isAdmin } = useBusiness()
  const session = useSession()
  const queryClient = useQueryClient()
  const [cart, dispatch] = useReducer(cartReducer, emptyCart)
  const [confirmClear, setConfirmClear] = useState(false)
  const [confirmRelease, setConfirmRelease] = useState(false)

  const onConfirmed = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: businessKeys.products(businessId) })
    void queryClient.invalidateQueries({ queryKey: businessKeys.sales(businessId) })
    void queryClient.invalidateQueries({ queryKey: businessKeys.dashboard(businessId) })
    void queryClient.invalidateQueries({ queryKey: businessKeys.movements(businessId) })
  }, [queryClient, businessId])

  const submission = useSaleSubmission({
    businessId, userId: session.usuario.usuario_id, cart, dispatch, onConfirmed,
  })
  const { phase, pending, problem, completed } = submission
  /** Mientras hay un envío o una operación sin resolver, el ticket no se modifica. */
  const frozen = phase !== 'editing'
  const busy = phase === 'submitting' || phase === 'checking'

  // Protege el ticket y las operaciones sin resolver de una salida accidental.
  const guard = cart.lines.length > 0 || pending !== null
  const blocker = useBlocker(({ currentLocation, nextLocation }) => guard && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!guard) return undefined
    const onBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [guard])

  const total = cartTotal(cart)
  const valid = cartIsValid(cart)
  const submit = () => {
    if (!valid || frozen) return
    submission.submit(linesFromCart(cart))
  }
  const edit = (action: Parameters<typeof dispatch>[0]) => {
    if (frozen) return
    submission.clearProblem()
    dispatch(action)
  }

  return (
    <div className="page">
      <PageHeader
        title="Nueva venta"
        description="Busca cada producto y agrégalo al ticket. El inventario se descuenta al registrar."
        actions={<ButtonLink to={`${basePath}/ventas`} variant="ghost">Ver historial</ButtonLink>}
      />

      {completed && (
        <Alert tone="success" live="polite" title={`Venta #${completed.venta_id} registrada por ${formatMoney(completed.total)}`}
          actions={(
            <>
              <ButtonLink size="sm" to={`${basePath}/ventas/${completed.venta_id}`}>Ver detalle</ButtonLink>
              <Button size="sm" variant="ghost" onClick={submission.dismissCompleted}>Cerrar aviso</Button>
            </>
          )}>
          El inventario ya se actualizó. Puedes registrar la siguiente venta.
        </Alert>
      )}

      <div className="split">
        <section className="card" aria-labelledby="ticket-titulo">
          <div className="card-header">
            <h2 id="ticket-titulo">Productos del ticket</h2>
            {cart.lines.length > 0 && !frozen && (
              <Button size="sm" variant="ghost" icon={<Trash2 aria-hidden="true" />} onClick={() => setConfirmClear(true)}>
                Vaciar
              </Button>
            )}
          </div>
          <div className="card-body stack">
            <ProductPicker businessId={businessId} autoFocus label="Buscar producto para agregar" disabled={frozen}
              onSelect={(product) => { submission.dismissCompleted(); edit({ type: 'add', product }) }} />
            {cart.lines.length === 0 ? (
              <EmptyState title="El ticket está vacío" icon={<ShoppingCart aria-hidden="true" />}>
                Escribe el nombre o SKU de un producto y presiona Enter para agregarlo.
              </EmptyState>
            ) : (
              <div className="table-wrap">
                <table className="table cart-table">
                  <caption className="sr-only">Productos agregados a la venta</caption>
                  <thead>
                    <tr>
                      <th scope="col">Producto</th>
                      <th scope="col">Cantidad</th>
                      <th scope="col" className="num hide-sm">Precio</th>
                      <th scope="col" className="num">Subtotal</th>
                      <th scope="col"><span className="sr-only">Quitar</span></th>
                    </tr>
                  </thead>
                  <tbody>
                    {cart.lines.map((line) => {
                      const error = lineError(line)
                      const subtotal = lineSubtotal(line)
                      const inputId = `cantidad-${line.lineId}`
                      return (
                        <tr key={line.lineId}>
                          <td className="cart-name">
                            <span className="cell-title">{line.name}</span>
                            <span className="cell-sub">
                              {line.sku ? `SKU ${line.sku} · ` : ''}{line.available} disponibles
                            </span>
                            {error && <span className="field-error" id={`${inputId}-error`}>{error}</span>}
                          </td>
                          <td className="cart-qty">
                            <div className="row" style={{ gap: 4, flexWrap: 'nowrap' }}>
                              <IconButton small label={`Restar uno a ${line.name}`}
                                disabled={frozen || (parseQuantity(line.quantityText) ?? 0) <= 1}
                                onClick={() => edit({ type: 'step', lineId: line.lineId, delta: -1 })}>
                                <Minus aria-hidden="true" />
                              </IconButton>
                              <label className="sr-only" htmlFor={inputId}>Cantidad de {line.name}</label>
                              <input id={inputId} className="input input-sm tabular" inputMode="numeric" style={{ width: 64, textAlign: 'center' }}
                                aria-invalid={error ? true : undefined} aria-describedby={error ? `${inputId}-error` : undefined}
                                value={line.quantityText} readOnly={frozen}
                                onChange={(event) => edit({ type: 'set-quantity', lineId: line.lineId, value: event.target.value })} />
                              <IconButton small label={`Sumar uno a ${line.name}`} disabled={frozen}
                                onClick={() => edit({ type: 'step', lineId: line.lineId, delta: 1 })}>
                                <Plus aria-hidden="true" />
                              </IconButton>
                            </div>
                          </td>
                          <td className="num hide-sm">{formatCents(line.unitPriceCents)}</td>
                          <td className="num cart-subtotal">{subtotal === null ? '—' : formatCents(subtotal)}</td>
                          <td className="actions cart-remove">
                            <IconButton small label={`Quitar ${line.name}`} disabled={frozen} onClick={() => edit({ type: 'remove', lineId: line.lineId })}>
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
          </div>
        </section>

        <aside className="card sale-summary" aria-labelledby="resumen-venta">
          <div className="card-header"><h2 id="resumen-venta">Resumen</h2></div>
          <div className="card-body stack">
            <div className="row-between text-secondary">
              <span>{plural(cart.lines.length, 'producto')}</span>
              <span>{plural(cartUnits(cart), 'unidad', 'unidades')}</span>
            </div>
            <div className="row-between" aria-live="polite">
              <span style={{ fontWeight: 600 }}>Total</span>
              <span className="tabular" style={{ fontSize: 'var(--text-3xl)', fontWeight: 600 }}>{formatCents(total)}</span>
            </div>
            <p className="text-xs text-muted">Precios vigentes del catálogo. Si alguno cambia antes de registrar, te pediremos confirmarlo.</p>

            {problem?.kind === 'price' && (
              <Alert tone="warning" live="assertive" title="Cambió el precio de un producto">
                <ul>
                  {problem.products.map((item) => (
                    <li key={item.producto_id}>
                      {item.nombre}: {formatMoney(item.precio_esperado)} → {formatMoney(item.precio_actual)}
                    </li>
                  ))}
                </ul>
                Revisa el nuevo total y vuelve a registrar.
              </Alert>
            )}
            {problem?.kind === 'stock' && (
              <Alert tone="danger" live="assertive" title="No hay existencias suficientes">
                <ul>
                  {problem.products.map((item) => (
                    <li key={item.producto_id}>{item.nombre}: hay {item.disponible}, pediste {item.solicitado}</li>
                  ))}
                </ul>
                Ajusta las cantidades marcadas.
              </Alert>
            )}
            {problem?.kind === 'error' && <Alert tone="danger" live="assertive" title="No se pudo registrar la venta">{problem.message}</Alert>}

            {pending && phase !== 'submitting' && (
              <Alert tone="warning" live="assertive"
                title={submission.knowledge === 'not_found' ? 'La venta no se registró' : 'Venta sin confirmar'}
                actions={(
                  <>
                    <Button size="sm" variant="primary" onClick={submission.retry} disabled={busy}>Reintentar registro</Button>
                    {submission.knowledge === 'not_found' ? (
                      <Button size="sm" variant="ghost" onClick={() => setConfirmRelease(true)} disabled={busy || !submission.settled}>
                        Volver a editar
                      </Button>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => void submission.check()} loading={phase === 'checking'} disabled={busy}>
                        Comprobar de nuevo
                      </Button>
                    )}
                  </>
                )}>
                {phase === 'checking' ? 'Comprobando si la venta se registró…'
                  : submission.knowledge === 'not_found'
                    ? submission.settled
                      ? 'Comprobamos que no se registró. Reintentar es seguro; también puedes volver a editar el ticket.'
                      : 'Todavía no aparece registrada. Espera unos segundos: la comprobaremos de nuevo.'
                    : submission.knowledge === 'check_failed'
                      ? 'No pudimos comprobar el resultado. Revisa tu conexión y vuelve a comprobar o reintenta: no se duplicará.'
                      : 'No sabemos si la venta se registró. Reintentar es seguro: si ya se guardó, no se duplicará.'}
                {!submission.ownsPending && (
                  <p className="text-sm" style={{ marginTop: 'var(--space-2)' }}>
                    {plural(pending.lines.length, 'producto')} por {formatCents(pendingTotal(pending))}, enviada el {new Date(pending.createdAt).toLocaleString('es-MX', { dateStyle: 'short', timeStyle: 'short' })}.
                  </p>
                )}
              </Alert>
            )}

            <Button variant="primary" size="lg" block onClick={submit} loading={phase === 'submitting'}
              disabled={!valid || frozen}>
              {phase === 'submitting' ? 'Registrando…' : 'Registrar venta'}
            </Button>
            {pending && !submission.ownsPending && cart.lines.length > 0 && (
              <p className="text-xs text-muted">Resuelve la venta sin confirmar antes de registrar este ticket; no se perderá.</p>
            )}
            {!valid && cart.lines.length > 0 && <p className="text-xs text-muted">Revisa los productos marcados para continuar.</p>}
          </div>
        </aside>
      </div>

      <ConfirmDialog
        open={confirmClear}
        title="¿Vaciar el ticket?"
        description="Se quitarán todos los productos agregados. No se registra ninguna venta."
        confirmLabel="Vaciar ticket"
        tone="danger"
        onConfirm={() => { edit({ type: 'clear' }); setConfirmClear(false) }}
        onCancel={() => setConfirmClear(false)}
      />
      <ConfirmDialog
        open={confirmRelease}
        title="¿Volver a editar el ticket?"
        description="Comprobamos que esta venta no se registró. Al registrar de nuevo se enviará como una operación nueva."
        confirmLabel="Volver a editar"
        onConfirm={() => { submission.release(); setConfirmRelease(false) }}
        onCancel={() => setConfirmRelease(false)}
      />
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title={pending ? '¿Salir con una venta sin confirmar?' : '¿Salir sin registrar la venta?'}
        description={pending
          ? 'La venta enviada todavía no se confirma. Al volver a Nueva venta la comprobaremos; no se duplicará.'
          : 'El ticket tiene productos que todavía no se registran. Si sales, se perderán.'}
        confirmLabel={pending ? 'Salir' : 'Salir sin registrar'}
        tone="danger"
        onConfirm={() => blocker.proceed?.()}
        onCancel={() => blocker.reset?.()}
      />
      {isAdmin && (
        <p className="text-sm text-muted no-print">
          ¿Necesitas registrar ventas de días pasados? Usa la <Link to={`${basePath}/ventas/historica`}>captura histórica</Link>; no modifica existencias.
        </p>
      )}
    </div>
  )
}
