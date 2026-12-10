import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Product } from '@/shared/api/types'
import { mockApi } from '@/test/harness'
import { resolveEnter } from '../model/productSearch'
import { ProductPicker } from './ProductPicker'

const product = (id: number, nombre: string, sku: string | null, stock = 5): Product => ({
  producto_id: id, negocio_id: 1, categoria_id: null, nombre, sku, precio_unitario: '10.00',
  stock_actual: stock, activo: true, dado_baja_en: null, dado_baja_por: null, motivo_baja: null,
})

const cafe = product(1, 'Café molido', 'CAF-1')
const cafeSoluble = product(2, 'Café soluble', 'CAF-2')
const leche = product(3, 'Leche entera', '7501000000017')
const agotado = product(4, 'Azúcar', '7501000000024', 0)
const catalog = [cafe, cafeSoluble, leche, agotado]

const matches = (q: string) => catalog.filter((item) =>
  item.nombre.toLowerCase().includes(q.toLowerCase()) || (item.sku ?? '').toLowerCase().includes(q.toLowerCase()))

/** Búsqueda simulada; `delays` permite respuestas lentas por término. */
function mockSearch(delays: Record<string, number> = {}) {
  return mockApi([{
    path: /^\/productos\/$/,
    respond: ({ url }: { url: URL }) => {
      const q = url.searchParams.get('q') ?? ''
      const items = matches(q)
      return new Promise((resolve) => setTimeout(() => resolve(items), delays[q] ?? 0))
    },
    headers: { 'X-Total-Count': '1' },
  }])
}

function setup() {
  const onSelect = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <ProductPicker businessId={1} onSelect={onSelect} label="Buscar producto" />
    </QueryClientProvider>,
  )
  return { onSelect, user: userEvent.setup(), input: screen.getByRole('combobox', { name: 'Buscar producto' }) }
}

afterEach(() => vi.unstubAllGlobals())

describe('ProductPicker', () => {
  it('un código escaneado con Enter inmediato agrega el producto exacto', async () => {
    mockSearch()
    const { onSelect, user, input } = setup()
    await user.type(input, '7501000000017{Enter}')
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(leche))
    expect(onSelect).toHaveBeenCalledOnce()
    expect(input).toHaveValue('')
    expect(input).toHaveFocus()
  })

  it('Enter nunca usa resultados de una búsqueda anterior', async () => {
    mockSearch({ '7509999999999': 150 })
    const { onSelect, user, input } = setup()
    await user.type(input, 'caf')
    await screen.findByRole('option', { name: /Café soluble/ })
    // Se reemplaza el texto por un código inexistente y se presiona Enter de inmediato:
    // en pantalla siguen los cafés (datos de la búsqueda anterior).
    await user.clear(input)
    await user.type(input, '7509999999999{Enter}')
    expect(await screen.findByText('No hay ningún producto con el SKU «7509999999999».')).toBeInTheDocument()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('una respuesta lenta del término anterior no se aplica al actual', async () => {
    mockSearch({ CAF: 300 })
    const { onSelect, user, input } = setup()
    await user.type(input, 'CAF{Enter}')
    await user.clear(input)
    await user.type(input, 'CAF-2{Enter}')
    await waitFor(() => expect(onSelect).toHaveBeenCalledWith(cafeSoluble))
    await new Promise((resolve) => setTimeout(resolve, 350))
    expect(onSelect).toHaveBeenCalledOnce()
  })

  it('con varios resultados Enter pide elegir y las flechas eligen', async () => {
    mockSearch()
    const { onSelect, user, input } = setup()
    await user.type(input, 'café')
    await screen.findByRole('option', { name: /Café soluble/ })
    await user.keyboard('{Enter}')
    expect(await screen.findByText(/Hay varios resultados/)).toBeInTheDocument()
    expect(onSelect).not.toHaveBeenCalled()
    await user.keyboard('{ArrowDown}{ArrowDown}')
    expect(input).toHaveAttribute('aria-activedescendant', expect.stringContaining('-2'))
    await user.keyboard('{Enter}')
    expect(onSelect).toHaveBeenCalledWith(cafeSoluble)
  })

  it('informa resultados vacíos y productos sin existencias', async () => {
    mockSearch()
    const { onSelect, user, input } = setup()
    await user.type(input, 'xyz')
    expect(await screen.findByText('No hay productos que coincidan con «xyz».')).toBeInTheDocument()
    await user.clear(input)
    await user.type(input, '7501000000024{Enter}')
    expect(await screen.findByText('«Azúcar» no tiene existencias disponibles.')).toBeInTheDocument()
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('muestra que está buscando mientras llegan los resultados', async () => {
    mockSearch({ leche: 200 })
    const { user, input } = setup()
    await user.type(input, 'leche')
    expect(await screen.findByText('Buscando «leche»…')).toBeInTheDocument()
    expect(await screen.findByRole('option', { name: /Leche entera/ })).toBeInTheDocument()
  })
})

describe('resolveEnter', () => {
  it('prefiere el SKU exacto sin distinguir mayúsculas', () => {
    expect(resolveEnter('caf-2', [cafe, cafeSoluble], 0, false)).toEqual({ product: cafeSoluble })
  })
  it('no adivina con un código inexistente aunque haya resultados', () => {
    expect(resolveEnter('7501', [leche], 0, false)).toEqual({ message: 'No hay ningún producto con el SKU «7501».' })
  })
  it('elige un único resultado por nombre, sin acentos', () => {
    expect(resolveEnter('cafe molido', [cafe], 0, false)).toEqual({ product: cafe })
  })
})
