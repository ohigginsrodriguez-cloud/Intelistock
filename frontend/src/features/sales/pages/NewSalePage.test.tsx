import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Product } from '@/shared/api/types'
import { mockApi, renderApp, session, sessionRoute, type MockRoute } from '@/test/harness'

const cafe: Product = {
  producto_id: 1, negocio_id: 1, categoria_id: null, nombre: 'Café molido', sku: 'CAF-1',
  precio_unitario: '68.50', stock_actual: 3, activo: true, dado_baja_en: null, dado_baja_por: null, motivo_baja: null,
}

const productSearch: MockRoute = { path: /^\/productos\/$/, respond: [cafe], headers: { 'X-Total-Count': '1' } }

afterEach(() => vi.unstubAllGlobals())

async function addCoffee() {
  const user = userEvent.setup()
  const search = await screen.findByRole('combobox', { name: 'Buscar producto para agregar' })
  await user.type(search, 'caf')
  await screen.findByRole('option', { name: /Café molido/ })
  await user.keyboard('{Enter}')
  return user
}

describe('nueva venta', () => {
  it('empieza vacía: ningún producto se agrega sin elegirlo', async () => {
    mockApi([sessionRoute(session()), productSearch])
    renderApp('/app/1/ventas/nueva')
    expect(await screen.findByText('El ticket está vacío')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Registrar venta' })).toBeDisabled()
  })

  it('registra con clave idempotente y precio esperado, y vacía el ticket al confirmar', async () => {
    const calls = mockApi([
      sessionRoute(session()), productSearch,
      {
        method: 'POST', path: /^\/ventas\/$/, status: 201,
        respond: { venta_id: 55, negocio_id: 1, fecha_hora: '2026-12-09T18:00:00', total: '68.50', detalles: [] },
      },
    ])
    renderApp('/app/1/ventas/nueva')
    const user = await addCoffee()
    await user.click(screen.getByRole('button', { name: 'Registrar venta' }))
    expect(await screen.findByText('Venta #55 registrada por $68.50')).toBeInTheDocument()
    const post = calls.find((call) => call.method === 'POST')
    expect(post?.headers.get('Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/)
    expect(post?.body).toEqual({
      negocio_id: 1, detalles: [{ producto_id: 1, cantidad: 1, precio_unitario_esperado: '68.50' }],
    })
    expect(screen.getByText('El ticket está vacío')).toBeInTheDocument()
  })

  it('tras un error de red conserva el ticket y reintenta con la misma clave', async () => {
    let attempts = 0
    const calls = mockApi([
      sessionRoute(session()), productSearch,
      {
        method: 'POST', path: /^\/ventas\/$/, status: 201,
        respond: () => {
          attempts += 1
          if (attempts === 1) throw new TypeError('fetch failed')
          return { venta_id: 56, negocio_id: 1, fecha_hora: '2026-12-09T18:00:00', total: '68.50', detalles: [] }
        },
      },
    ])
    // El primer intento simula que la respuesta se perdió en la red.
    const original = globalThis.fetch
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'POST' && attempts === 0) {
        attempts += 1
        calls.push({ method: 'POST', path: '/ventas/', body: JSON.parse(String(init.body)), headers: new Headers(init.headers) })
        throw new TypeError('fetch failed')
      }
      return original(input, init)
    }))
    renderApp('/app/1/ventas/nueva')
    const user = await addCoffee()
    await user.click(screen.getByRole('button', { name: 'Registrar venta' }))
    expect(await screen.findByText(/No sabemos si la venta se registró/)).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Cantidad de Café molido' })).toHaveValue('1')
    await user.click(screen.getByRole('button', { name: 'Reintentar registro' }))
    expect(await screen.findByText('Venta #56 registrada por $68.50')).toBeInTheDocument()
    const keys = calls.filter((call) => call.method === 'POST').map((call) => call.headers.get('Idempotency-Key'))
    expect(keys).toHaveLength(2)
    expect(keys[0]).toBe(keys[1])
  })

  it('muestra el conflicto de existencias sin perder el ticket', async () => {
    mockApi([
      sessionRoute(session()), productSearch,
      {
        method: 'POST', path: /^\/ventas\/$/, status: 409,
        respond: {
          detail: 'Stock insuficiente para la venta', code: 'stock_insuficiente',
          productos: [{ producto_id: 1, nombre: 'Café molido', disponible: 0, solicitado: 1 }],
        },
      },
    ])
    renderApp('/app/1/ventas/nueva')
    const user = await addCoffee()
    await user.click(screen.getByRole('button', { name: 'Registrar venta' }))
    expect(await screen.findByText('No hay existencias suficientes')).toBeInTheDocument()
    expect(screen.getByText('Café molido: hay 0, pediste 1')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar venta' })).toBeDisabled())
  })

  it('avisa cuando cambió el precio y actualiza el total', async () => {
    mockApi([
      sessionRoute(session()), productSearch,
      {
        method: 'POST', path: /^\/ventas\/$/, status: 409,
        respond: {
          detail: 'El precio cambió', code: 'precio_cambiado',
          productos: [{ producto_id: 1, nombre: 'Café molido', precio_esperado: '68.50', precio_actual: '70.00' }],
        },
      },
    ])
    renderApp('/app/1/ventas/nueva')
    const user = await addCoffee()
    await user.click(screen.getByRole('button', { name: 'Registrar venta' }))
    expect(await screen.findByText('Cambió el precio de un producto')).toBeInTheDocument()
    expect(screen.getAllByText('$70.00').length).toBeGreaterThan(0)
  })
})
