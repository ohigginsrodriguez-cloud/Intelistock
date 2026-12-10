import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, SESSION_EXPIRED_EVENT, api, apiPage, query, setCsrfToken } from './client'

function respond(status: number, body: unknown, headers: Record<string, string> = {}) {
  return vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(() => Promise.resolve(new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json', ...headers },
  })))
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

  it('un total ausente o no numérico es una respuesta inválida, no cero', async () => {
    vi.stubGlobal('fetch', respond(200, [{ id: 1 }]))
    const missing = (await apiPage('/ventas/').catch((caught: unknown) => caught)) as ApiError
    expect(missing.kind).toBe('invalid_response')
    vi.stubGlobal('fetch', respond(200, [{ id: 1 }], { 'X-Total-Count': 'abc' }))
    expect(((await apiPage('/ventas/').catch((caught: unknown) => caught)) as ApiError).kind).toBe('invalid_response')
    vi.stubGlobal('fetch', respond(200, { no: 'lista' }, { 'X-Total-Count': '1' }))
    expect(((await apiPage('/ventas/').catch((caught: unknown) => caught)) as ApiError).kind).toBe('invalid_response')
  })

  it('un JSON exitoso ilegible es inválido y, en escrituras, incierto', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"venta_id": 1', { status: 201 })))
    const error = (await api('/ventas/', { method: 'POST' }).catch((caught: unknown) => caught)) as ApiError
    expect(error.kind).toBe('invalid_response')
    expect(error.resultadoIncierto).toBe(true)
  })

  it('valida la forma de la respuesta cuando se indica', async () => {
    vi.stubGlobal('fetch', respond(201, { otra: 'cosa' }))
    const isSale = (data: unknown): data is { venta_id: number } =>
      typeof data === 'object' && data !== null && typeof (data as { venta_id?: unknown }).venta_id === 'number'
    const error = (await api('/ventas/', { method: 'POST' }, isSale).catch((caught: unknown) => caught)) as ApiError
    expect(error.kind).toBe('invalid_response')
    vi.stubGlobal('fetch', respond(201, { venta_id: 7 }))
    expect(await api('/ventas/', { method: 'POST' }, isSale)).toEqual({ venta_id: 7 })
  })

  it('una señal ya cancelada no envía la solicitud', async () => {
    const fetchMock = respond(200, {})
    vi.stubGlobal('fetch', fetchMock)
    const controller = new AbortController()
    controller.abort()
    const error = (await api('/x', { signal: controller.signal }).catch((caught: unknown) => caught)) as ApiError
    expect(error.kind).toBe('aborted')
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('el tiempo límite cubre la lectura del cuerpo', async () => {
    vi.useFakeTimers()
    try {
      vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => {
        // Encabezados inmediatos; el cuerpo nunca termina salvo que se cancele.
        const stream = new ReadableStream({
          start(controller) {
            init.signal?.addEventListener('abort', () => controller.error(new DOMException('abort', 'AbortError')))
          },
        })
        return Promise.resolve(new Response(stream, { status: 200 }))
      }))
      const pending = api('/lento', { timeoutMs: 1000 }).catch((caught: unknown) => caught)
      await vi.advanceTimersByTimeAsync(1001)
      const error = (await pending) as ApiError
      expect(error.kind).toBe('timeout')
      expect(error.resultadoIncierto).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('distingue cancelación de tiempo límite y de falla de red', async () => {
    vi.stubGlobal('fetch', vi.fn((_url: string, init: RequestInit) => new Promise((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => reject(new DOMException('abort', 'AbortError')))
    })))
    const controller = new AbortController()
    const pending = api('/x', { signal: controller.signal }).catch((caught: unknown) => caught)
    controller.abort()
    expect(((await pending) as ApiError).kind).toBe('aborted')
  })

  it('un cuerpo de error ilegible conserva el estado HTTP', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>502</html>', { status: 502 })))
    const error = (await api('/x').catch((caught: unknown) => caught)) as ApiError
    expect(error.status).toBe(502)
    expect(error.kind).toBe('server')
  })

  it('construye la query sin valores vacíos', () => {
    expect(query({ a: 1, b: '', c: null, d: undefined, e: 'x y' })).toBe('?a=1&e=x+y')
    expect(query({})).toBe('')
  })
})
