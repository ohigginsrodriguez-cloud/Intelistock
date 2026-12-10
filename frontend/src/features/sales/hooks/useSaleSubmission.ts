/**
 * Ciclo de envío de una venta actual.
 *
 *   editing ──registrar──▶ submitting ──201──▶ editing (+ venta confirmada)
 *                              │  4xx definitivo ─▶ editing (+ problema, ticket conservado)
 *                              └  red/tiempo/5xx/respuesta ilegible ─▶ unresolved
 *   unresolved ──comprobar──▶ checking ──200──▶ confirmada
 *                                        └─404─▶ unresolved (no registrada: reintentar o liberar)
 *
 * Mientras exista una operación sin resolver (de esta pestaña, de otra o de
 * antes de recargar) no se crea otra: reintentar reutiliza su clave y su copia
 * exacta. Toda respuesta se asocia a la clave con que se envió.
 */
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ApiError, newIdempotencyKey } from '@/shared/api/client'
import type { ConflictProduct, RegisteredSale } from '@/shared/api/types'
import { getSaleOperation, registerSale } from '../api'
import { cartFingerprint, parseQuantity, type Cart, type CartAction } from '../model/cart'
import {
  clearPendingSale, parsePendingSale, readPendingRaw, subscribePendingSale, writePendingSale, type PendingSale,
} from '../model/pendingSale'

/** Tiempo tras el último envío durante el cual la solicitud aún podría llegar al servidor. */
export const SETTLE_MS = 30_000

export type SubmitProblem =
  | { kind: 'price'; products: ConflictProduct[] }
  | { kind: 'stock'; products: ConflictProduct[] }
  | { kind: 'error'; message: string }

export type SubmissionPhase = 'editing' | 'submitting' | 'checking' | 'unresolved'

/** Qué sabemos de una operación sin resolver. */
export type UnresolvedState = 'unknown' | 'check_failed' | 'not_found'

interface Options {
  businessId: number
  userId: number
  cart: Cart
  dispatch: (action: CartAction) => void
  onConfirmed: (sale: RegisteredSale) => void
}

function usePendingSale(userId: number, businessId: number): PendingSale | null {
  const raw = useSyncExternalStore(subscribePendingSale, () => readPendingRaw(userId, businessId), () => null)
  return useMemo(() => parsePendingSale(raw, userId, businessId), [raw, userId, businessId])
}

export function useSaleSubmission({ businessId, userId, cart, dispatch, onConfirmed }: Options) {
  const stored = usePendingSale(userId, businessId)
  // Respaldo en memoria si el navegador no permite guardar.
  const [memory, setMemory] = useState<PendingSale | null>(null)
  const pending = stored ?? (memory && memory.businessId === businessId && memory.userId === userId ? memory : null)
  const [inFlight, setInFlight] = useState<'send' | 'check' | null>(null)
  const [knowledge, setKnowledge] = useState<UnresolvedState>('unknown')
  const [problem, setProblem] = useState<SubmitProblem | null>(null)
  const [completed, setCompleted] = useState<RegisteredSale | null>(null)
  const [now, setNow] = useState(() => Date.now())
  // Refs leídas solo en eventos y respuestas asíncronas; se sincronizan tras cada render.
  const activeKey = useRef<string | null>(null)
  const pendingRef = useRef<PendingSale | null>(null)
  const busyRef = useRef(false)
  const cartRef = useRef(cart)
  const pendingKey = pending?.key ?? null
  useEffect(() => {
    activeKey.current = pendingKey
    pendingRef.current = pending
    cartRef.current = cart
  })

  const forget = useCallback((key: string) => {
    clearPendingSale(userId, businessId, key)
    setMemory((current) => (current?.key === key ? null : current))
    setKnowledge('unknown')
  }, [userId, businessId])

  const confirm = useCallback((op: PendingSale, sale: RegisteredSale) => {
    if (activeKey.current !== op.key) return
    forget(op.key)
    setProblem(null)
    setCompleted(sale)
    // Solo se vacía el ticket que se envió; un ticket distinto de esta pestaña se conserva.
    if (cartFingerprint(cartRef.current) === op.fingerprint) dispatch({ type: 'clear' })
    onConfirmed(sale)
  }, [dispatch, forget, onConfirmed])

  const reject = useCallback((op: PendingSale, error: ApiError) => {
    if (activeKey.current !== op.key) return
    forget(op.key)
    if (cartRef.current.lines.length === 0) dispatch({ type: 'restore', cart: op.cart })
    const owns = cartRef.current.lines.length === 0 || cartFingerprint(cartRef.current) === op.fingerprint
    const products = (error.data.productos as ConflictProduct[] | undefined) ?? []
    if (error.code === 'precio_cambiado' && owns) {
      dispatch({
        type: 'update-prices',
        prices: products.filter((item) => item.precio_actual).map((item) => ({ productId: item.producto_id, price: item.precio_actual as string })),
      })
      setProblem({ kind: 'price', products })
    } else if (error.code === 'stock_insuficiente' && owns) {
      dispatch({
        type: 'update-availability',
        availability: products.map((item) => ({ productId: item.producto_id, available: item.disponible ?? 0 })),
      })
      setProblem({ kind: 'stock', products })
    } else {
      setProblem({ kind: 'error', message: error.message })
    }
  }, [dispatch, forget])

  const send = useCallback(async (op: PendingSale) => {
    const sent: PendingSale = { ...op, sentAt: new Date().toISOString() }
    if (!writePendingSale(sent)) setMemory(sent)
    activeKey.current = sent.key
    pendingRef.current = sent
    busyRef.current = true
    setInFlight('send')
    setKnowledge('unknown')
    setProblem(null)
    try {
      confirm(sent, await registerSale(businessId, sent.lines, sent.key))
    } catch (error) {
      if (error instanceof ApiError && !error.resultadoIncierto && error.kind !== 'aborted') reject(sent, error)
      // Cualquier otro caso es incierto: la operación queda pendiente con la misma clave.
    } finally {
      busyRef.current = false
      setInFlight(null)
      setNow(Date.now())
    }
  }, [businessId, confirm, reject])

  const check = useCallback(async () => {
    const op = pendingRef.current
    if (!op || busyRef.current) return
    busyRef.current = true
    setInFlight('check')
    try {
      confirm(op, await getSaleOperation(businessId, op.key))
    } catch (error) {
      if (activeKey.current === op.key) {
        setKnowledge(error instanceof ApiError && error.kind === 'not_found' ? 'not_found' : 'check_failed')
      }
    } finally {
      busyRef.current = false
      setInFlight(null)
      setNow(Date.now())
    }
  }, [businessId, confirm])

  /** Inicia una operación nueva con una copia inmutable del ticket. */
  const submit = useCallback((lines: PendingSale['lines']) => {
    if (pendingRef.current || busyRef.current) return
    setCompleted(null)
    const snapshot: Cart = structuredClone(cartRef.current)
    void send({
      version: 1, key: newIdempotencyKey(), userId, businessId,
      createdAt: new Date().toISOString(), sentAt: new Date().toISOString(),
      lines: lines.map((line) => ({ ...line })), cart: snapshot, fingerprint: cartFingerprint(snapshot),
    })
  }, [send, userId, businessId])

  const retry = useCallback(() => {
    if (pendingRef.current && !busyRef.current) void send(pendingRef.current)
  }, [send])

  const sentAt = pending ? Date.parse(pending.sentAt) : 0
  const settled = !pending || now - sentAt >= SETTLE_MS

  /** Libera una operación que el servidor confirmó que no registró, para editar el ticket. */
  const release = useCallback(() => {
    if (!pending || inFlight || knowledge !== 'not_found' || !settled) return
    if (cartRef.current.lines.length === 0) dispatch({ type: 'restore', cart: pending.cart })
    forget(pending.key)
  }, [pending, inFlight, knowledge, settled, dispatch, forget])

  // Al encontrar una operación sin resolver (recarga u otra pestaña) se comprueba sola.
  useEffect(() => {
    if (pendingKey) void check()
  }, [pendingKey, check])

  // La operación pendiente no se copia al ticket: si otra pestaña la resuelve,
  // aquí no queda un ticket idéntico que pudiera registrarse dos veces. Solo
  // vuelve al ticket (vacío) cuando se rechaza o se libera.

  // Cuando pase la ventana de espera, vuelve a comprobar para permitir liberar.
  useEffect(() => {
    if (!pending || settled || inFlight) return undefined
    const timer = window.setTimeout(() => { setNow(Date.now()); void check() }, sentAt + SETTLE_MS - Date.now() + 50)
    return () => window.clearTimeout(timer)
  }, [pending, settled, sentAt, inFlight, check])

  const phase: SubmissionPhase = inFlight === 'send' ? 'submitting'
    : inFlight === 'check' ? 'checking'
      : pending ? 'unresolved' : 'editing'

  return {
    phase,
    pending,
    /** El ticket en pantalla es el que se envió. */
    ownsPending: !!pending && cartFingerprint(cart) === pending.fingerprint,
    knowledge,
    settled,
    problem,
    completed,
    submit,
    retry,
    check,
    release,
    dismissCompleted: () => setCompleted(null),
    clearProblem: () => setProblem(null),
  }
}

export const linesFromCart = (cart: Cart) => cart.lines.map((line) => ({
  producto_id: line.productId,
  cantidad: parseQuantity(line.quantityText) ?? 0,
  precio_unitario_esperado: line.unitPrice,
}))
