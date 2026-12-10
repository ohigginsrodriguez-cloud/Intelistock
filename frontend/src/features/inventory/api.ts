/** API pública del módulo de inventario (también la usa Ventas para buscar productos). */
import { api, apiPage, query, type Page } from '@/shared/api/client'
import type { Movement, MovementType, Product } from '@/shared/api/types'

export interface ProductFilters {
  q?: string
  activo?: 'true' | 'false' | ''
  existencias?: 'sin_stock' | 'con_stock' | ''
  orden?: string
}

export function listProducts(
  businessId: number, filters: ProductFilters, offset = 0, limit = 25, signal?: AbortSignal,
): Promise<Page<Product>> {
  return apiPage<Product>(`/productos/${query({
    negocio_id: businessId, q: filters.q, activo: filters.activo, existencias: filters.existencias,
    orden: filters.orden, limit, offset,
  })}`, { signal })
}

/** Búsqueda para registrar ventas: solo activos, por nombre o SKU. */
export function searchProducts(businessId: number, text: string, signal?: AbortSignal, includeInactive = false) {
  return listProducts(businessId, { q: text, activo: includeInactive ? '' : 'true' }, 0, 20, signal)
}

export const getProduct = (productId: number, signal?: AbortSignal) =>
  api<Product>(`/productos/${productId}`, { signal })

export interface ProductInput {
  nombre: string
  sku: string | null
  precio_unitario: string
  stock_actual?: number
}

export const createProduct = (businessId: number, input: ProductInput) =>
  api<Product>('/productos/', { method: 'POST', body: { negocio_id: businessId, ...input } })

export const updateProduct = (productId: number, input: Partial<ProductInput>) =>
  api<Product>(`/productos/${productId}`, { method: 'PATCH', body: input })

export const deactivateProduct = (productId: number, motivo: string, key: string) =>
  api(`/productos/${productId}/baja`, { method: 'POST', body: { motivo }, idempotencyKey: key })

export const registerEntry = (productId: number, cantidad: number, motivo: string, key: string) =>
  api(`/productos/${productId}/inventario/entradas`, { method: 'POST', body: { cantidad, motivo }, idempotencyKey: key })

export const adjustStock = (productId: number, saldoObjetivo: number, motivo: string, key: string) =>
  api(`/productos/${productId}/inventario/ajustes`, {
    method: 'POST', body: { saldo_objetivo: saldoObjetivo, motivo }, idempotencyKey: key,
  })

export interface MovementFilters {
  producto_id?: string
  tipo?: MovementType | ''
  desde?: string
  hasta?: string
}

export const listMovements = (
  businessId: number, filters: MovementFilters, offset = 0, limit = 50, signal?: AbortSignal,
) => apiPage<Movement>(`/negocios/${businessId}/movimientos${query({ ...filters, limit, offset })}`, { signal })
