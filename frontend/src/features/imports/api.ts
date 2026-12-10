import { LONG_TIMEOUT_MS, api, apiPage, query } from '@/shared/api/client'
import type { Coverage, DataQuality, ImportDetail, ImportPreview, ImportRecord, ImportResult } from '@/shared/api/types'

function upload(path: string, businessId: number, file: File) {
  const form = new FormData()
  form.append('archivo', file)
  return { path: `${path}${query({ negocio_id: businessId })}`, form }
}

export function validateImport(businessId: number, file: File) {
  const { path, form } = upload('/importacion/ventas/validar', businessId, file)
  return api<ImportPreview>(path, { method: 'POST', body: form, timeoutMs: LONG_TIMEOUT_MS })
}

/** No se reintenta: el servidor rechaza con 409 el mismo archivo dos veces. */
export function confirmImport(businessId: number, file: File) {
  const { path, form } = upload('/importacion/ventas', businessId, file)
  return api<ImportResult & { mensaje: string; filas_procesadas: number }>(path, {
    method: 'POST', body: form, timeoutMs: LONG_TIMEOUT_MS,
  })
}

export const listImports = (businessId: number, offset: number, limit: number, signal?: AbortSignal) =>
  apiPage<ImportRecord>(`/importacion/ventas${query({ negocio_id: businessId, limit, offset })}`, { signal })

export const getImport = (businessId: number, importId: number, signal?: AbortSignal) =>
  api<ImportDetail>(`/importacion/ventas/${importId}${query({ negocio_id: businessId })}`, { signal })

export const fetchDataQuality = (businessId: number, desde: string, hasta: string, signal?: AbortSignal) =>
  api<DataQuality>(`/negocios/${businessId}/calidad-datos${query({ desde, hasta })}`, { signal })

export const listCoverage = (businessId: number, signal?: AbortSignal) =>
  api<Coverage[]>(`/negocios/${businessId}/cobertura-historica`, { signal })

export const confirmCoverage = (businessId: number, desde: string, hasta: string) =>
  api<Coverage>(`/negocios/${businessId}/cobertura-historica`, {
    method: 'POST', body: { fecha_desde: desde, fecha_hasta: hasta },
  })
