import { api, apiDownload, apiPage, query, type Page } from '@/shared/api/client'
import type { RegisteredSale, Sale, SaleSummary } from '@/shared/api/types'

export interface SalesFilters {
  desde?: string
  hasta?: string
  origen?: string
  estado?: string
  venta_id?: string
  producto_id?: string
}

export function listSales(
  businessId: number, filters: SalesFilters, offset: number, limit: number, signal?: AbortSignal,
): Promise<Page<SaleSummary>> {
  return apiPage<SaleSummary>(`/ventas/${query({ negocio_id: businessId, ...filters, limit, offset })}`, { signal })
}

export const getSale = (saleId: number, signal?: AbortSignal) => api<Sale>(`/ventas/${saleId}`, { signal })

/** Exporta todas las ventas que cumplen los filtros (no solo la página visible). */
export const exportSales = (businessId: number, filters: SalesFilters) =>
  apiDownload(`/ventas/exportar${query({ negocio_id: businessId, ...filters })}`, 'ventas.csv')

export interface SaleLineInput {
  producto_id: number
  cantidad: number
  precio_unitario_esperado: string
}

/** Validación en tiempo de ejecución: de esta respuesta depende vaciar el ticket. */
export function isRegisteredSale(data: unknown): data is RegisteredSale {
  const sale = data as Partial<RegisteredSale> | null
  return !!sale && typeof sale === 'object' && Number.isSafeInteger(sale.venta_id)
    && typeof sale.total === 'string' && Array.isArray(sale.detalles)
}

export const registerSale = (businessId: number, lines: SaleLineInput[], key: string) =>
  api<RegisteredSale>('/ventas/', {
    method: 'POST', body: { negocio_id: businessId, detalles: lines }, idempotencyKey: key,
  }, isRegisteredSale)

/** Resultado de un envío por su clave idempotente (404 si no registró una venta). */
export const getSaleOperation = (businessId: number, key: string, signal?: AbortSignal) =>
  api<RegisteredSale>(`/ventas/operaciones/${encodeURIComponent(key)}${query({ negocio_id: businessId })}`, { signal }, isRegisteredSale)

export interface HistoricalLineInput {
  producto_id: number
  cantidad: number
  precio_unitario: string
}

export const registerHistoricalSale = (businessId: number, fecha: string, lines: HistoricalLineInput[], key: string) =>
  api<RegisteredSale>('/ventas/historicas', {
    method: 'POST', body: { negocio_id: businessId, fecha, detalles: lines }, idempotencyKey: key,
  })

export const cancelSale = (saleId: number, motivo: string, key: string) =>
  api(`/ventas/${saleId}/anulacion`, { method: 'POST', body: { motivo }, idempotencyKey: key })
