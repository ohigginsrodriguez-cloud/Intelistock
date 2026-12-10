/**
 * Venta enviada cuyo resultado todavía no se confirma.
 *
 * Se guarda en `localStorage` **antes** de enviar, con la clave idempotente y
 * la copia exacta de lo enviado, para que una recarga, otra pestaña o una
 * respuesta perdida nunca generen un segundo intento con otra clave.
 *
 * - Ámbito: una operación por cuenta y negocio (`…:<usuario>:<negocio>`); otra
 *   cuenta en el mismo navegador no la ve.
 * - Retención: hasta que se resuelve (confirmada por el servidor, rechazada de
 *   forma definitiva o liberada tras comprobar que no se registró).
 * - Contenido: productos, cantidades y precios del ticket; sin tokens ni datos
 *   de sesión.
 */
import type { SaleLineInput } from '../api'
import type { Cart } from './cart'

export interface PendingSale {
  version: 1
  key: string
  userId: number
  businessId: number
  createdAt: string
  /** Último envío (de cualquier pestaña). */
  sentAt: string
  lines: SaleLineInput[]
  cart: Cart
  fingerprint: string
}

const PREFIX = 'intelistock:venta-pendiente:v1'
export const PENDING_SALE_EVENT = 'intelistock:venta-pendiente'

export const pendingSaleStorageKey = (userId: number, businessId: number) => `${PREFIX}:${userId}:${businessId}`

function storage(): Storage | null {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

const isLine = (value: unknown): value is SaleLineInput => {
  const line = value as Partial<SaleLineInput> | null
  return !!line && Number.isSafeInteger(line.producto_id) && Number.isSafeInteger(line.cantidad)
    && (line.cantidad ?? 0) > 0 && typeof line.precio_unitario_esperado === 'string'
}

export function parsePendingSale(raw: string | null, userId: number, businessId: number): PendingSale | null {
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<PendingSale>
    const valid = value.version === 1 && typeof value.key === 'string' && /^[0-9a-f-]{36}$/.test(value.key)
      && value.userId === userId && value.businessId === businessId
      && Array.isArray(value.lines) && value.lines.length > 0 && value.lines.every(isLine)
      && Array.isArray(value.cart?.lines) && typeof value.sentAt === 'string' && typeof value.fingerprint === 'string'
    return valid ? (value as PendingSale) : null
  } catch {
    return null
  }
}

export function readPendingRaw(userId: number, businessId: number): string | null {
  try {
    return storage()?.getItem(pendingSaleStorageKey(userId, businessId)) ?? null
  } catch {
    return null
  }
}

/** Devuelve `false` si el navegador no permite guardar (la operación sigue, sin recuperación tras recargar). */
export function writePendingSale(pending: PendingSale): boolean {
  let saved = false
  try {
    const target = storage()
    if (target) {
      target.setItem(pendingSaleStorageKey(pending.userId, pending.businessId), JSON.stringify(pending))
      saved = true
    }
  } catch {
    saved = false
  }
  window.dispatchEvent(new Event(PENDING_SALE_EVENT))
  return saved
}

/** Borra la operación solo si sigue siendo la misma (otra pestaña pudo iniciar otra). */
export function clearPendingSale(userId: number, businessId: number, key: string): void {
  try {
    const target = storage()
    const current = parsePendingSale(target?.getItem(pendingSaleStorageKey(userId, businessId)) ?? null, userId, businessId)
    if (target && (current === null || current.key === key)) target.removeItem(pendingSaleStorageKey(userId, businessId))
  } catch {
    // Sin almacenamiento no hay nada que borrar.
  }
  window.dispatchEvent(new Event(PENDING_SALE_EVENT))
}

export function subscribePendingSale(callback: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key.startsWith(PREFIX)) callback()
  }
  window.addEventListener('storage', onStorage)
  window.addEventListener(PENDING_SALE_EVENT, callback)
  return () => {
    window.removeEventListener('storage', onStorage)
    window.removeEventListener(PENDING_SALE_EVENT, callback)
  }
}
