/**
 * Cliente HTTP único de la aplicación.
 *
 * - Cookie de sesión HttpOnly (mismo origen) y token CSRF en escrituras.
 * - Errores estructurados (`ApiError`) con estado, código de dominio y datos.
 * - Cancelación mediante `AbortSignal` (TanStack Query la provee).
 * - Nunca reintenta escrituras: los reintentos seguros usan la misma
 *   `Idempotency-Key`, que decide el llamador.
 * - No registra cuerpos de respuesta.
 */

const API_BASE_URL: string = import.meta.env.VITE_API_URL || '/api'
const TIMEOUT_MS = 20_000
export const LONG_TIMEOUT_MS = 120_000

let csrfToken: string | null = null

export function setCsrfToken(value: string | null | undefined): void {
  csrfToken = value || null
}

export const SESSION_EXPIRED_EVENT = 'intelistock:session-expired'

export type ApiErrorKind =
  | 'network'
  | 'timeout'
  | 'unauthenticated'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'validation'
  | 'unavailable'
  | 'server'
  | 'aborted'

export class ApiError extends Error {
  readonly status: number
  readonly kind: ApiErrorKind
  readonly code: string | null
  readonly data: Record<string, unknown>
  /** Errores de validación por campo (FastAPI 422). */
  readonly fieldErrors: Record<string, string>

  constructor(params: {
    message: string
    status: number
    kind: ApiErrorKind
    code?: string | null
    data?: Record<string, unknown>
    fieldErrors?: Record<string, string>
  }) {
    super(params.message)
    this.name = 'ApiError'
    this.status = params.status
    this.kind = params.kind
    this.code = params.code ?? null
    this.data = params.data ?? {}
    this.fieldErrors = params.fieldErrors ?? {}
  }

  /** La solicitud pudo llegar al servidor sin que sepamos el resultado. */
  get resultadoIncierto(): boolean {
    return this.kind === 'network' || this.kind === 'timeout' || this.status >= 500
  }
}

function kindForStatus(status: number): ApiErrorKind {
  if (status === 401) return 'unauthenticated'
  if (status === 403) return 'forbidden'
  if (status === 404 || status === 410) return 'not_found'
  if (status === 409 || status === 428) return 'conflict'
  if (status === 422 || status === 400 || status === 413) return 'validation'
  if (status === 503) return 'unavailable'
  return 'server'
}

const VALIDATION_MESSAGES: Record<string, string> = {
  missing: 'Este dato es obligatorio.',
  string_too_short: 'El texto es demasiado corto.',
  string_too_long: 'El texto es demasiado largo.',
  greater_than: 'Debe ser mayor.',
  greater_than_equal: 'El valor es demasiado bajo.',
  less_than_equal: 'El valor es demasiado alto.',
  int_parsing: 'Escribe un número entero.',
  decimal_parsing: 'Escribe un importe válido.',
  date_from_datetime_parsing: 'Escribe una fecha válida.',
}

interface ValidationItem {
  loc?: unknown[]
  msg?: string
  type?: string
}

function parseValidation(detail: ValidationItem[]): { message: string; fieldErrors: Record<string, string> } {
  const fieldErrors: Record<string, string> = {}
  for (const item of detail) {
    const loc = (item.loc ?? []).filter((part) => part !== 'body' && part !== 'query')
    const field = loc.map(String).join('.') || '_'
    const raw = item.msg?.replace(/^Value error, /, '') ?? ''
    fieldErrors[field] ??= (item.type && VALIDATION_MESSAGES[item.type]) || raw || 'Dato no válido.'
  }
  const first = Object.values(fieldErrors)[0]
  return { message: first ?? 'Revisa los datos marcados.', fieldErrors }
}

export interface RequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  headers?: Record<string, string>
  signal?: AbortSignal
  timeoutMs?: number
  idempotencyKey?: string
  /** Ruta pública que no debe disparar el cierre de sesión al recibir 401. */
  anonymous?: boolean
}

export interface ApiResponse<T> {
  data: T
  headers: Headers
}

async function send(path: string, options: RequestOptions): Promise<Response> {
  const { method = 'GET', body, signal, timeoutMs = TIMEOUT_MS, idempotencyKey } = options
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(new DOMException('timeout', 'TimeoutError')), timeoutMs)
  const onAbort = () => controller.abort(signal?.reason)
  signal?.addEventListener('abort', onAbort, { once: true })

  const headers: Record<string, string> = { Accept: 'application/json', ...options.headers }
  let payload: BodyInit | undefined
  if (body instanceof FormData) {
    payload = body
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  if (method !== 'GET' && csrfToken) headers['X-CSRF-Token'] = csrfToken
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey

  try {
    return await fetch(`${API_BASE_URL}${path}`, {
      method,
      body: payload,
      headers,
      credentials: 'same-origin',
      signal: controller.signal,
    })
  } catch (error) {
    if (signal?.aborted) {
      throw new ApiError({ message: 'Solicitud cancelada.', status: 0, kind: 'aborted' })
    }
    if (controller.signal.aborted) {
      throw new ApiError({
        message: 'El servidor tardó demasiado en responder. Revisa tu conexión e inténtalo de nuevo.',
        status: 0,
        kind: 'timeout',
      })
    }
    throw new ApiError({
      message: 'No se pudo conectar con IntelliStock. Revisa tu conexión a internet.',
      status: 0,
      kind: 'network',
      data: { cause: String(error) },
    })
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', onAbort)
  }
}

async function toError(response: Response, anonymous: boolean): Promise<ApiError> {
  const body = (await response.json().catch(() => ({}))) as Record<string, unknown>
  const kind = kindForStatus(response.status)
  if (kind === 'unauthenticated' && !anonymous) {
    setCsrfToken(null)
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
  }
  const detail = body.detail
  if (Array.isArray(detail)) {
    const { message, fieldErrors } = parseValidation(detail as ValidationItem[])
    return new ApiError({ message, status: response.status, kind: 'validation', data: body, fieldErrors })
  }
  const fallback: Record<ApiErrorKind, string> = {
    network: 'No se pudo conectar.',
    timeout: 'Tiempo de espera agotado.',
    unauthenticated: 'Tu sesión terminó. Inicia sesión de nuevo.',
    forbidden: 'No tienes permiso para realizar esta acción.',
    not_found: 'No encontramos lo que buscas.',
    conflict: 'La operación entra en conflicto con información actual.',
    validation: 'Revisa los datos e inténtalo de nuevo.',
    unavailable: 'El servicio no está disponible en este momento.',
    server: 'Ocurrió un error inesperado. Inténtalo de nuevo.',
    aborted: 'Solicitud cancelada.',
  }
  return new ApiError({
    message: typeof detail === 'string' && kind !== 'server' ? detail : fallback[kind],
    status: response.status,
    kind,
    code: typeof body.code === 'string' ? body.code : null,
    data: body,
  })
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<ApiResponse<T>> {
  const response = await send(path, options)
  if (!response.ok) throw await toError(response, Boolean(options.anonymous))
  if (response.status === 204) return { data: undefined as T, headers: response.headers }
  const data = (await response.json().catch(() => null)) as T
  return { data, headers: response.headers }
}

export async function api<T>(path: string, options: RequestOptions = {}): Promise<T> {
  return (await apiRequest<T>(path, options)).data
}

export interface Page<T> {
  items: T[]
  total: number
}

/** Listados paginados: el total filtrado llega en `X-Total-Count`. */
export async function apiPage<T>(path: string, options: RequestOptions = {}): Promise<Page<T>> {
  const { data, headers } = await apiRequest<T[]>(path, options)
  const total = Number(headers.get('X-Total-Count'))
  return { items: data, total: Number.isFinite(total) ? total : data.length }
}

/** Descarga un archivo generado por el servidor (exportaciones). */
export async function apiDownload(path: string, fallbackName: string, signal?: AbortSignal): Promise<void> {
  const response = await send(path, { signal, timeoutMs: LONG_TIMEOUT_MS, headers: { Accept: 'text/csv' } })
  if (!response.ok) throw await toError(response, false)
  const blob = await response.blob()
  const disposition = response.headers.get('Content-Disposition') ?? ''
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] ?? fallbackName
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

export function query(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== null && value !== undefined && value !== '') search.set(key, String(value))
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

export function newIdempotencyKey(): string {
  return crypto.randomUUID()
}
