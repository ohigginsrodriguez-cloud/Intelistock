/**
 * Carrito de una venta actual.
 *
 * - Empieza vacío; cada producto lo agrega la persona explícitamente.
 * - Agregar un producto ya presente incrementa su cantidad (una línea por
 *   producto, como exige el backend).
 * - Las cantidades se guardan como texto para no corregir en silencio lo que
 *   se escribe; la validación explica el problema.
 * - Importes en centavos enteros. El total definitivo lo calcula el servidor.
 */
import { multiplyCents, toCents, type Cents } from '@/shared/lib/money'
import type { Product } from '@/shared/api/types'

export interface CartLine {
  lineId: string
  productId: number
  name: string
  sku: string | null
  unitPrice: string
  unitPriceCents: Cents
  available: number
  quantityText: string
}

export interface Cart {
  lines: CartLine[]
  nextId: number
}

export const emptyCart: Cart = { lines: [], nextId: 1 }

export type CartAction =
  | { type: 'add'; product: Product }
  | { type: 'set-quantity'; lineId: string; value: string }
  | { type: 'step'; lineId: string; delta: 1 | -1 }
  | { type: 'remove'; lineId: string }
  | { type: 'update-prices'; prices: { productId: number; price: string }[] }
  | { type: 'update-availability'; availability: { productId: number; available: number }[] }
  | { type: 'clear' }
  | { type: 'restore'; cart: Cart }

export function parseQuantity(text: string): number | null {
  if (!/^\d+$/.test(text.trim())) return null
  const value = Number(text.trim())
  return Number.isSafeInteger(value) ? value : null
}

export function cartReducer(state: Cart, action: CartAction): Cart {
  switch (action.type) {
    case 'add': {
      const existing = state.lines.find((line) => line.productId === action.product.producto_id)
      if (existing) {
        const quantity = (parseQuantity(existing.quantityText) ?? 0) + 1
        return {
          ...state,
          lines: state.lines.map((line) => line.lineId === existing.lineId
            ? { ...line, quantityText: String(quantity), available: action.product.stock_actual }
            : line),
        }
      }
      const price = action.product.precio_unitario
      return {
        nextId: state.nextId + 1,
        lines: [...state.lines, {
          lineId: `linea-${state.nextId}`,
          productId: action.product.producto_id,
          name: action.product.nombre,
          sku: action.product.sku,
          unitPrice: price,
          unitPriceCents: toCents(price) ?? 0,
          available: action.product.stock_actual,
          quantityText: '1',
        }],
      }
    }
    case 'set-quantity':
      return {
        ...state,
        lines: state.lines.map((line) => line.lineId === action.lineId ? { ...line, quantityText: action.value } : line),
      }
    case 'step':
      return {
        ...state,
        lines: state.lines.map((line) => {
          if (line.lineId !== action.lineId) return line
          const next = Math.max(1, (parseQuantity(line.quantityText) ?? 0) + action.delta)
          return { ...line, quantityText: String(next) }
        }),
      }
    case 'remove':
      return { ...state, lines: state.lines.filter((line) => line.lineId !== action.lineId) }
    case 'update-prices':
      return {
        ...state,
        lines: state.lines.map((line) => {
          const change = action.prices.find((item) => item.productId === line.productId)
          return change ? { ...line, unitPrice: change.price, unitPriceCents: toCents(change.price) ?? line.unitPriceCents } : line
        }),
      }
    case 'update-availability':
      return {
        ...state,
        lines: state.lines.map((line) => {
          const change = action.availability.find((item) => item.productId === line.productId)
          return change ? { ...line, available: change.available } : line
        }),
      }
    case 'clear':
      return { ...emptyCart, nextId: state.nextId }
    case 'restore':
      return { lines: action.cart.lines, nextId: Math.max(state.nextId, action.cart.nextId) }
  }
}

export function lineError(line: CartLine): string | null {
  const quantity = parseQuantity(line.quantityText)
  if (quantity === null || quantity < 1) return 'Escribe una cantidad entera mayor que cero.'
  if (line.available <= 0) return 'Sin existencias disponibles.'
  if (quantity > line.available) return `Solo hay ${line.available} disponibles.`
  return null
}

export function lineSubtotal(line: CartLine): Cents | null {
  const quantity = parseQuantity(line.quantityText)
  return quantity === null ? null : multiplyCents(line.unitPriceCents, quantity)
}

export function cartTotal(cart: Cart): Cents {
  return cart.lines.reduce((sum, line) => sum + (lineSubtotal(line) ?? 0), 0)
}

export function cartUnits(cart: Cart): number {
  return cart.lines.reduce((sum, line) => sum + (parseQuantity(line.quantityText) ?? 0), 0)
}

export function cartIsValid(cart: Cart): boolean {
  return cart.lines.length > 0 && cart.lines.every((line) => lineError(line) === null)
}

/** Huella del contenido: si cambia, la clave idempotente anterior ya no aplica. */
export function cartFingerprint(cart: Cart): string {
  return cart.lines
    .map((line) => `${line.productId}:${line.quantityText.trim()}`)
    .sort()
    .join('|')
}
