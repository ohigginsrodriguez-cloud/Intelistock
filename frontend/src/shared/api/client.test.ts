import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, SESSION_EXPIRED_EVENT, api, apiPage, query, setCsrfToken } from './client'

function respond(status: number, body: unknown, headers: Record<string, string> = {}) {
  return vi.fn().mockResolvedValue(new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json', ...headers },
  }))
}

afterEach(() => {
  vi.unstubAllGlobals()
  setCsrfToken(null)
})

describe('cliente API', () => {
  it('envía CSRF e Idempotency-Key solo en escrituras', async () => {
    const fetchMock = respond(201, { ok: true })
    vi.stubGlobal('fetch', fetchMock)
    setCsrfToken('csrf-1')
    await api('/ventas/', { method: 'POST', body: { a: 1 }, idempotencyKey: 'clave-1' })
    const headers = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>
    expect(headers['X-CSRF-Token']).toBe('csrf-1')
    expect(headers['Idempotency-Key']).toBe('clave-1')
    expect(headers['Content-Type']).toBe('application/json')

    await api('/ventas/')
    const getHeaders = fetchMock.mock.calls[1]?.[1]?.headers as Record<string, string>
    expect(getHeaders['X-CSRF-Token']).toBeUndefined()
  })

  it('convierte errores de dominio con código y datos', async () => {
    vi.stubGlobal('fetch', respond(409, {
      detail: 'Stock insuficiente para la venta', code: 'stock_insuficiente', productos: [{ producto_id: 1 }],
    }))
    const error = await api('/ventas/', { method: 'POST' }).catch((caught: unknown) => caught)
    expect(error).toBeInstanceOf(ApiError)
    expect((error as ApiError).code).toBe('stock_insuficiente')
    expect((error as ApiError).kind).toBe('conflict')
    expect((error as ApiError).data.productos).toHaveLength(1)
    expect((error as ApiError).resultadoIncierto).toBe(false)
  })

  it('traduce errores de validación por campo', async () => {
    vi.stubGlobal('fetch', respond(422, {
      detail: [{ loc: ['body', 'nombre'], msg: 'Field required', type: 'missing' }],
    }))
    const error = (await api('/productos/', { method: 'POST' }).catch((caught: unknown) => caught)) as ApiError
    expect(error.fieldErrors.nombre).toBe('Este dato es obligatorio.')
    expect(error.message).toBe('Este dato es obligatorio.')
  })

  it('no expone mensajes internos de errores 500 y los marca como inciertos', async () => {
    vi.stubGlobal('fetch', respond(500, { detail: 'Traceback interno' }))
    const error = (await api('/x', { method: 'POST' }).catch((caught: unknown) => caught)) as ApiError
    expect(error.message).not.toMatch(/Traceback/)
    expect(error.resultadoIncierto).toBe(true)
  })

  it('una falla de red es un resultado incierto', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')))
    const error = (await api('/x', { method: 'POST' }).catch((caught: unknown) => caught)) as ApiError
    expect(error.kind).toBe('network')
    expect(error.resultadoIncierto).toBe(true)
  })

  it('avisa a la aplicación cuando la sesión expira', async () => {
    vi.stubGlobal('fetch', respond(401, { detail: 'Sesión no válida o caducada' }))
    const listener = vi.fn()
    window.addEventListener(SESSION_EXPIRED_EVENT, listener)
    await api('/productos/').catch(() => undefined)
    window.removeEventListener(SESSION_EXPIRED_EVENT, listener)
    expect(listener).toHaveBeenCalledOnce()
  })

  it('lee el total filtrado del encabezado X-Total-Count', async () => {
    vi.stubGlobal('fetch', respond(200, [{ id: 1 }], { 'X-Total-Count': '42' }))
    const page = await apiPage('/ventas/')
    expect(page.total).toBe(42)
    expect(page.items).toHaveLength(1)
  })

  it('construye la query sin valores vacíos', () => {
    expect(query({ a: 1, b: '', c: null, d: undefined, e: 'x y' })).toBe('?a=1&e=x+y')
    expect(query({})).toBe('')
  })
})
