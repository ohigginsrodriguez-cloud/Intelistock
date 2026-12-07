import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  activarCuentaInvitacion,
  crearInvitacionRegistro,
  predecirTodos,
  setCsrfToken,
  validarInvitacionRegistro,
} from './api'

function respuestaOk(data = {}) {
  return Promise.resolve({
    ok: true,
    status: 200,
    json: () => Promise.resolve(data),
  })
}

describe('API de invitaciones', () => {
  beforeEach(() => {
    setCsrfToken(null)
    vi.stubGlobal('fetch', vi.fn(() => respuestaOk()))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('crea una invitación con POST y cuerpo JSON', async () => {
    await crearInvitacionRegistro({ nombre_negocio_sugerido: 'Abarrotes' })

    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('/api/auth/invitaciones')
    expect(options.method).toBe('POST')
    expect(options.body).toBe(JSON.stringify({ nombre_negocio_sugerido: 'Abarrotes' }))
    expect(options.headers).toMatchObject({ 'Content-Type': 'application/json' })
  })

  it('valida la invitación con GET y codifica el token en la ruta', async () => {
    await validarInvitacionRegistro('abc/def?x=1')

    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('/api/auth/invitaciones/abc%2Fdef%3Fx%3D1')
    expect(options.method).toBeUndefined()
  })

  it('activa la cuenta sin enviar un CSRF viejo', async () => {
    setCsrfToken('token-de-una-sesion-anterior')

    await activarCuentaInvitacion({
      token: 'invitacion',
      nombre_negocio: 'Abarrotes',
      username: 'admin',
      password: 'clave-segura-123',
    })

    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('/api/auth/invitaciones/activar')
    expect(options.method).toBe('POST')
    expect(options.body).toBe(JSON.stringify({
      token: 'invitacion',
      nombre_negocio: 'Abarrotes',
      username: 'admin',
      password: 'clave-segura-123',
    }))
    expect(options.headers).not.toHaveProperty('X-CSRF-Token')
  })
})

describe('API de predicciones', () => {
  beforeEach(() => {
    setCsrfToken(null)
    vi.stubGlobal('fetch', vi.fn(() => respuestaOk()))
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('solicita la predicción de todos los productos por POST y con query', async () => {
    await predecirTodos(7, {
      horizonte_dias: 15,
      unidad_horizonte: 'operativo',
      limit: 20,
    })

    expect(fetch).toHaveBeenCalledTimes(1)
    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('/api/ml/predecir-todos?negocio_id=7&horizonte_dias=15&unidad_horizonte=operativo&limit=20')
    expect(options.method).toBe('POST')
    expect(options.body).toBeUndefined()
  })

  it('omite los parámetros opcionales que no se envían', async () => {
    await predecirTodos(3)

    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('/api/ml/predecir-todos?negocio_id=3')
    expect(options.method).toBe('POST')
    expect(options.body).toBeUndefined()
  })
})
