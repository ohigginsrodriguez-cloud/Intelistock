import { describe, expect, it } from 'vitest'
import type { Product } from '@/shared/api/types'
import {
  cartFingerprint, cartIsValid, cartReducer, cartTotal, emptyCart, lineError,
} from './cart'

function product(id: number, price: string, stock: number): Product {
  return {
    producto_id: id, negocio_id: 1, categoria_id: null, nombre: `Producto ${id}`, sku: null,
    precio_unitario: price, stock_actual: stock, activo: true,
    dado_baja_en: null, dado_baja_por: null, motivo_baja: null,
  }
}

describe('carrito de venta', () => {
  it('empieza vacío y no es válido sin productos elegidos', () => {
    expect(emptyCart.lines).toEqual([])
    expect(cartIsValid(emptyCart)).toBe(false)
  })

  it('agregar el mismo producto incrementa la cantidad en una sola línea', () => {
    let cart = cartReducer(emptyCart, { type: 'add', product: product(1, '10.50', 5) })
    cart = cartReducer(cart, { type: 'add', product: product(1, '10.50', 5) })
    expect(cart.lines).toHaveLength(1)
    expect(cart.lines[0]?.quantityText).toBe('2')
  })

  it('usa identificadores de línea estables, no posiciones', () => {
    let cart = cartReducer(emptyCart, { type: 'add', product: product(1, '1.00', 5) })
    cart = cartReducer(cart, { type: 'add', product: product(2, '1.00', 5) })
    const secondId = cart.lines[1]?.lineId
    cart = cartReducer(cart, { type: 'remove', lineId: cart.lines[0]?.lineId ?? '' })
    expect(cart.lines[0]?.lineId).toBe(secondId)
  })

  it('calcula el total en centavos sin errores de punto flotante', () => {
    let cart = cartReducer(emptyCart, { type: 'add', product: product(1, '0.10', 10) })
    cart = cartReducer(cart, { type: 'set-quantity', lineId: cart.lines[0]?.lineId ?? '', value: '3' })
    cart = cartReducer(cart, { type: 'add', product: product(2, '0.20', 10) })
    expect(cartTotal(cart)).toBe(50) // 0.30 + 0.20, no 0.5000000001
  })

  it('explica cantidades inválidas en lugar de corregirlas en silencio', () => {
    let cart = cartReducer(emptyCart, { type: 'add', product: product(1, '1.00', 3) })
    const id = cart.lines[0]?.lineId ?? ''
    cart = cartReducer(cart, { type: 'set-quantity', lineId: id, value: '5' })
    expect(lineError(cart.lines[0]!)).toBe('Solo hay 3 disponibles.')
    expect(cart.lines[0]?.quantityText).toBe('5')
    cart = cartReducer(cart, { type: 'set-quantity', lineId: id, value: '1.5' })
    expect(lineError(cart.lines[0]!)).toMatch(/entera/)
    expect(cartIsValid(cart)).toBe(false)
  })

  it('la huella cambia al cambiar el contenido (nueva clave idempotente)', () => {
    const cart = cartReducer(emptyCart, { type: 'add', product: product(1, '1.00', 3) })
    const more = cartReducer(cart, { type: 'step', lineId: cart.lines[0]?.lineId ?? '', delta: 1 })
    expect(cartFingerprint(cart)).not.toBe(cartFingerprint(more))
  })

  it('aplica precios actualizados por el servidor', () => {
    const cart = cartReducer(emptyCart, { type: 'add', product: product(1, '10.00', 3) })
    const updated = cartReducer(cart, { type: 'update-prices', prices: [{ productId: 1, price: '12.00' }] })
    expect(cartTotal(updated)).toBe(1200)
  })

  it('vaciar conserva el contador de identificadores', () => {
    const cart = cartReducer(emptyCart, { type: 'add', product: product(1, '1.00', 3) })
    const cleared = cartReducer(cart, { type: 'clear' })
    const again = cartReducer(cleared, { type: 'add', product: product(1, '1.00', 3) })
    expect(again.lines[0]?.lineId).not.toBe(cart.lines[0]?.lineId)
  })
})
