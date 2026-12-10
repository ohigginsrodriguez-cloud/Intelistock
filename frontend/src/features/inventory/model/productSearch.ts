import type { Product } from '@/shared/api/types'

const normalize = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase()
const sameSku = (product: Product, typed: string) => !!product.sku && normalize(product.sku) === normalize(typed)
/** Texto con forma de código (sin espacios y con dígitos): no se adivina un producto parecido. */
const looksLikeCode = (typed: string) => /^\S+$/.test(typed) && /\d/.test(typed)

export type EnterOutcome = { product: Product } | { message: string } | null

/**
 * Decide qué agrega Enter con resultados que pertenecen exactamente a `typed`.
 *
 * 1. Coincidencia exacta de SKU (lector de códigos).
 * 2. La opción que la persona eligió con las flechas o el ratón.
 * 3. Un único resultado cuyo nombre contiene lo escrito.
 * Nunca se recurre a otro resultado si se escribió un código que no existe.
 */
export function resolveEnter(typed: string, items: Product[], active: number, navigated: boolean): EnterOutcome {
  const text = typed.trim()
  if (!text) return null
  const bySku = items.find((product) => sameSku(product, text))
  if (bySku) return { product: bySku }
  if (navigated && items[active]) return { product: items[active] }
  if (looksLikeCode(text)) return { message: `No hay ningún producto con el SKU «${text}».` }
  if (items.length === 0) return { message: `No hay productos que coincidan con «${text}».` }
  const byName = items.filter((product) => normalize(product.nombre).includes(normalize(text)))
  if (items.length === 1 && byName.length === 1) return { product: byName[0] as Product }
  return { message: 'Hay varios resultados: elige uno con las flechas o el ratón.' }
}
