import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Product } from '@/shared/api/types'
import { mockApi, renderApp, session, sessionRoute, type MockRoute } from '@/test/harness'
import { PENDING_SALE_EVENT, pendingSaleStorageKey, type PendingSale } from '../model/pendingSale'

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

  it('congela el ticket mientras se envía y no permite un segundo envío', async () => {
    let release: (() => void) | undefined
    const calls = mockApi([
      sessionRoute(session()), productSearch,
      {
        method: 'POST', path: /^\/ventas\/$/, status: 201,
        respond: () => new Promise((resolve) => {
          release = () => resolve({ venta_id: 60, negocio_id: 1, fecha_hora: '2026-12-09T18:00:00', total: '68.50', detalles: [] })
        }),
      },
    ])
    renderApp('/app/1/ventas/nueva')
    const user = await addCoffee()
    await user.click(screen.getByRole('button', { name: 'Registrar venta' }))
    const pendingButton = await screen.findByRole('button', { name: /Registrando/ })
    expect(pendingButton).toBeDisabled()
    expect(screen.getByRole('combobox', { name: 'Buscar producto para agregar' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Sumar uno a Café molido' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Quitar Café molido' })).toBeDisabled()
    expect(screen.queryByRole('button', { name: 'Vaciar' })).not.toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Cantidad de Café molido' })).toHaveAttribute('readonly')
    await user.click(pendingButton)
    // La operación queda guardada antes de recibir respuesta.
    const stored = JSON.parse(localStorage.getItem(pendingSaleStorageKey(7, 1)) ?? 'null') as PendingSale
    expect(stored.lines).toEqual([{ producto_id: 1, cantidad: 1, precio_unitario_esperado: '68.50' }])
    release?.()
    expect(await screen.findByText('Venta #60 registrada por $68.50')).toBeInTheDocument()
    expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1)
    expect(localStorage.getItem(pendingSaleStorageKey(7, 1))).toBeNull()
  })

  it('recupera tras recargar una venta que se guardó aunque la respuesta se perdió', async () => {
    const key = '0b6a8f2e-1111-4c3d-9e8f-123456789abc'
    localStorage.setItem(pendingSaleStorageKey(7, 1), JSON.stringify(pendingRecord(key)))
    const calls = mockApi([
      sessionRoute(session()), productSearch,
      {
        path: /^\/ventas\/operaciones\//,
        respond: { venta_id: 61, negocio_id: 1, fecha_hora: '2026-12-09T18:00:00', total: '68.50', detalles: [] },
      },
    ])
    renderApp('/app/1/ventas/nueva')
    expect(await screen.findByText('Venta #61 registrada por $68.50')).toBeInTheDocument()
    const check = calls.find((call) => call.path.startsWith('/ventas/operaciones/'))
    expect(check?.path).toBe(`/ventas/operaciones/${key}?negocio_id=1`)
    expect(calls.some((call) => call.method === 'POST')).toBe(false)
    expect(localStorage.getItem(pendingSaleStorageKey(7, 1))).toBeNull()
    expect(screen.getByText('El ticket está vacío')).toBeInTheDocument()
  })

  it('si no se registró, reintenta con la misma clave y el mismo contenido', async () => {
    const key = '0b6a8f2e-2222-4c3d-9e8f-123456789abc'
    localStorage.setItem(pendingSaleStorageKey(7, 1), JSON.stringify(pendingRecord(key)))
    const calls = mockApi([
      sessionRoute(session()), productSearch,
      { path: /^\/ventas\/operaciones\//, status: 404, respond: { detail: 'No hay', code: 'operacion_no_encontrada' } },
      {
        method: 'POST', path: /^\/ventas\/$/, status: 201,
        respond: { venta_id: 62, negocio_id: 1, fecha_hora: '2026-12-09T18:00:00', total: '137.00', detalles: [] },
      },
    ])
    renderApp('/app/1/ventas/nueva')
    expect(await screen.findByText('La venta no se registró')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Registrar venta' })).toBeDisabled()
    const user = userEvent.setup()
    await user.click(screen.getByRole('button', { name: 'Reintentar registro' }))
    expect(await screen.findByText('Venta #62 registrada por $137.00')).toBeInTheDocument()
    const post = calls.find((call) => call.method === 'POST')
    expect(post?.headers.get('Idempotency-Key')).toBe(key)
    expect(post?.body).toEqual({ negocio_id: 1, detalles: [{ producto_id: 1, cantidad: 2, precio_unitario_esperado: '68.50' }] })
  })

  it('tras comprobar que no se registró permite volver a editar sin perder el ticket', async () => {
    const key = '0b6a8f2e-3333-4c3d-9e8f-123456789abc'
    localStorage.setItem(pendingSaleStorageKey(7, 1), JSON.stringify(pendingRecord(key)))
    mockApi([
      sessionRoute(session()), productSearch,
      { path: /^\/ventas\/operaciones\//, status: 404, respond: { detail: 'No hay', code: 'operacion_no_encontrada' } },
    ])
    renderApp('/app/1/ventas/nueva')
    const user = userEvent.setup()
    await user.click(await screen.findByRole('button', { name: 'Volver a editar' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Volver a editar' }))
    expect(await screen.findByRole('textbox', { name: 'Cantidad de Café molido' })).toHaveValue('2')
    expect(screen.getByRole('button', { name: 'Registrar venta' })).toBeEnabled()
    expect(localStorage.getItem(pendingSaleStorageKey(7, 1))).toBeNull()
  })

  it('un rechazo definitivo libera la operación y conserva el ticket', async () => {
    mockApi([
      sessionRoute(session()), productSearch,
      { method: 'POST', path: /^\/ventas\/$/, status: 403, respond: { detail: 'El negocio está suspendido' } },
    ])
    renderApp('/app/1/ventas/nueva')
    const user = await addCoffee()
    await user.click(screen.getByRole('button', { name: 'Registrar venta' }))
    expect(await screen.findByText('El negocio está suspendido')).toBeInTheDocument()
    expect(localStorage.getItem(pendingSaleStorageKey(7, 1))).toBeNull()
    expect(screen.getByRole('textbox', { name: 'Cantidad de Café molido' })).toHaveValue('1')
    expect(screen.getByRole('combobox', { name: 'Buscar producto para agregar' })).toBeEnabled()
  })

  it('una operación de otra pestaña bloquea un nuevo envío sin tocar el ticket propio', async () => {
    mockApi([
      sessionRoute(session()), productSearch,
      { path: /^\/ventas\/operaciones\//, status: 503, respond: { detail: 'No disponible' } },
    ])
    renderApp('/app/1/ventas/nueva')
    const user = await addCoffee()
    await user.click(screen.getByRole('button', { name: 'Sumar uno a Café molido' }))
    await user.click(screen.getByRole('button', { name: 'Sumar uno a Café molido' }))
    act(() => {
      localStorage.setItem(pendingSaleStorageKey(7, 1), JSON.stringify(pendingRecord('0b6a8f2e-4444-4c3d-9e8f-123456789abc')))
      window.dispatchEvent(new Event(PENDING_SALE_EVENT))
    })
    expect(await screen.findByText(/No pudimos comprobar el resultado/)).toBeInTheDocument()
    expect(screen.getByText(/2 productos|1 producto por \$137.00/)).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'Cantidad de Café molido' })).toHaveValue('3')
    expect(screen.getByRole('button', { name: 'Registrar venta' })).toBeDisabled()
  })

  it('no muestra operaciones pendientes de otra cuenta ni de otro negocio', async () => {
    localStorage.setItem(pendingSaleStorageKey(8, 1), JSON.stringify({ ...pendingRecord('0b6a8f2e-5555-4c3d-9e8f-123456789abc'), userId: 8 }))
    localStorage.setItem(pendingSaleStorageKey(7, 2), JSON.stringify({ ...pendingRecord('0b6a8f2e-6666-4c3d-9e8f-123456789abc'), businessId: 2 }))
    const calls = mockApi([sessionRoute(session()), productSearch])
    renderApp('/app/1/ventas/nueva')
    expect(await screen.findByText('El ticket está vacío')).toBeInTheDocument()
    expect(screen.queryByText('Venta sin confirmar')).not.toBeInTheDocument()
    expect(calls.some((call) => call.path.startsWith('/ventas/operaciones/'))).toBe(false)
  })
})

function pendingRecord(key: string): PendingSale {
  const sentAt = new Date(Date.now() - 120_000).toISOString()
  return {
    version: 1, key, userId: 7, businessId: 1, createdAt: sentAt, sentAt,
    lines: [{ producto_id: 1, cantidad: 2, precio_unitario_esperado: '68.50' }],
    cart: {
      nextId: 2,
      lines: [{
        lineId: 'linea-1', productId: 1, name: 'Café molido', sku: 'CAF-1', unitPrice: '68.50',
        unitPriceCents: 6850, available: 3, quantityText: '2',
      }],
    },
    fingerprint: '1:2',
  }
}
