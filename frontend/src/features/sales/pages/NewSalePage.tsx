import { useEffect, useReducer, useRef, useState } from 'react'
import { Link, useBlocker } from 'react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Minus, Plus, ShoppingCart, Trash2 } from 'lucide-react'
import { ApiError, newIdempotencyKey } from '@/shared/api/client'
import { businessKeys } from '@/shared/api/keys'
import type { ConflictProduct, RegisteredSale } from '@/shared/api/types'
import { useBusiness } from '@/shared/context/business'
import { Button, ButtonLink, IconButton } from '@/shared/components/ui/Button'
import { ConfirmDialog } from '@/shared/components/ui/ConfirmDialog'
import { PageHeader } from '@/shared/components/ui/Display'
import { Alert, EmptyState } from '@/shared/components/feedback/States'
import { formatCents, formatMoney } from '@/shared/lib/money'
import { plural } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { ProductPicker } from '@/features/inventory'
import { registerSale } from '../api'
import {
  cartFingerprint, cartIsValid, cartReducer, cartTotal, cartUnits, emptyCart, lineError, lineSubtotal, parseQuantity,
} from '../model/cart'

type SubmitProblem =
  | { kind: 'uncertain'; message: string }
  | { kind: 'price'; products: ConflictProduct[] }
  | { kind: 'stock'; products: ConflictProduct[] }
  | { kind: 'error'; message: string }

export default function NewSalePage() {
  useDocumentTitle('Nueva venta')
  const { businessId, basePath, isAdmin } = useBusiness()
  const queryClient = useQueryClient()
  const [cart, dispatch] = useReducer(cartReducer, emptyCart)
  const [problem, setProblem] = useState<SubmitProblem | null>(null)
  const [completed, setCompleted] = useState<RegisteredSale | null>(null)
  const [confirmClear, setConfirmClear] = useState(false)
  // Una clave por contenido: reintentar lo mismo no duplica la venta.
  const keyRef = useRef<{ key: string; fingerprint: string } | null>(null)
  const fingerprint = cartFingerprint(cart)

  const mutation = useMutation({
    mutationFn: () => {
      if (!keyRef.current || keyRef.current.fingerprint !== fingerprint) {
        keyRef.current = { key: newIdempotencyKey(), fingerprint }
      }
      return registerSale(businessId, cart.lines.map((line) => ({
        producto_id: line.productId,
        cantidad: parseQuantity(line.quantityText) ?? 0,
        precio_unitario_esperado: line.unitPrice,
      })), keyRef.current.key)
    },
    onSuccess: (sale) => {
      keyRef.current = null
      setProblem(null)
      setCompleted(sale)
      dispatch({ type: 'clear' })
      void queryClient.invalidateQueries({ queryKey: businessKeys.products(businessId) })
      void queryClient.invalidateQueries({ queryKey: businessKeys.sales(businessId) })
      void queryClient.invalidateQueries({ queryKey: businessKeys.dashboard(businessId) })
      void queryClient.invalidateQueries({ queryKey: businessKeys.movements(businessId) })
    },
    onError: (error) => {
      if (!(error instanceof ApiError)) {
        setProblem({ kind: 'error', message: 'No se pudo registrar la venta.' })
        return
      }
      const products = (error.data.productos as ConflictProduct[] | undefined) ?? []
      if (error.code === 'precio_cambiado') {
        dispatch({
          type: 'update-prices',
          prices: products.filter((item) => item.precio_actual).map((item) => ({ productId: item.producto_id, price: item.precio_actual as string })),
        })
        setProblem({ kind: 'price', products })
      } else if (error.code === 'stock_insuficiente') {
        dispatch({
          type: 'update-availability',
          availability: products.map((item) => ({ productId: item.producto_id, available: item.disponible ?? 0 })),
        })
        setProblem({ kind: 'stock', products })
      } else if (error.resultadoIncierto) {
        setProblem({
          kind: 'uncertain',
          message: 'No sabemos si la venta se registró. Vuelve a intentarlo: si ya se guardó no se duplicará.',
        })
      } else {
        // Rechazo definitivo: un nuevo intento usará una clave nueva.
        keyRef.current = null
        setProblem({ kind: 'error', message: error.message })
      }
    },
  })

  // Protege el carrito de una salida accidental.
  const dirty = cart.lines.length > 0 && !mutation.isPending
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname)
  useEffect(() => {
    if (!dirty) return undefined
    const onBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault() }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [dirty])

  const total = cartTotal(cart)
  const valid = cartIsValid(cart)
  const submit = () => {
    if (!valid || mutation.isPending) return
    setProblem(null)
    mutation.mutate()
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
              <Button size="sm" variant="ghost" onClick={() => setCompleted(null)}>Cerrar aviso</Button>
            </>
          )}>
          El inventario ya se actualizó. Puedes registrar la siguiente venta.
        </Alert>
      )}

      <div className="split">
        <section className="card" aria-labelledby="ticket-titulo">
          <div className="card-header">
            <h2 id="ticket-titulo">Productos del ticket</h2>
            {cart.lines.length > 0 && (
              <Button size="sm" variant="ghost" icon={<Trash2 aria-hidden="true" />} onClick={() => setConfirmClear(true)}>
                Vaciar
              </Button>
            )}
          </div>
          <div className="card-body stack">
            <ProductPicker businessId={businessId} autoFocus label="Buscar producto para agregar"
              onSelect={(product) => { setCompleted(null); setProblem(null); dispatch({ type: 'add', product }) }} />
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
                                disabled={(parseQuantity(line.quantityText) ?? 0) <= 1}
                                onClick={() => dispatch({ type: 'step', lineId: line.lineId, delta: -1 })}>
                                <Minus aria-hidden="true" />
                              </IconButton>
                              <label className="sr-only" htmlFor={inputId}>Cantidad de {line.name}</label>
                              <input id={inputId} className="input input-sm tabular" inputMode="numeric" style={{ width: 64, textAlign: 'center' }}
                                aria-invalid={error ? true : undefined} aria-describedby={error ? `${inputId}-error` : undefined}
                                value={line.quantityText}
                                onChange={(event) => dispatch({ type: 'set-quantity', lineId: line.lineId, value: event.target.value })} />
                              <IconButton small label={`Sumar uno a ${line.name}`}
                                onClick={() => dispatch({ type: 'step', lineId: line.lineId, delta: 1 })}>
                                <Plus aria-hidden="true" />
                              </IconButton>
                            </div>
                          </td>
                          <td className="num hide-sm">{formatCents(line.unitPriceCents)}</td>
                          <td className="num cart-subtotal">{subtotal === null ? '—' : formatCents(subtotal)}</td>
                          <td className="actions cart-remove">
                            <IconButton small label={`Quitar ${line.name}`} onClick={() => dispatch({ type: 'remove', lineId: line.lineId })}>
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
            {problem?.kind === 'uncertain' && <Alert tone="warning" live="assertive" title="Resultado incierto">{problem.message}</Alert>}
            {problem?.kind === 'error' && <Alert tone="danger" live="assertive" title="No se pudo registrar la venta">{problem.message}</Alert>}

            <Button variant="primary" size="lg" block onClick={submit} loading={mutation.isPending}
              disabled={!valid}>
              {mutation.isPending ? 'Registrando…' : problem?.kind === 'uncertain' ? 'Reintentar registro' : 'Registrar venta'}
            </Button>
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
        onConfirm={() => { dispatch({ type: 'clear' }); keyRef.current = null; setProblem(null); setConfirmClear(false) }}
        onCancel={() => setConfirmClear(false)}
      />
      <ConfirmDialog
        open={blocker.state === 'blocked'}
        title="¿Salir sin registrar la venta?"
        description="El ticket tiene productos que todavía no se registran. Si sales, se perderán."
        confirmLabel="Salir sin registrar"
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
