import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import DashboardPage from './DashboardPage'
import { listarProductos } from '../../routes/api'

vi.mock('../../routes/api', () => ({
  listarProductos: vi.fn(),
  normalizarProducto: (producto) => ({
    id: String(producto.producto_id),
    sku: `PROD-${producto.producto_id}`,
    name: producto.nombre,
    available: producto.stock_actual,
    precio_unitario: Number(producto.precio_unitario),
  }),
}))

describe('DashboardPage', () => {
  beforeEach(() => {
    vi.mocked(listarProductos).mockResolvedValue([
      {
        producto_id: 1,
        nombre: 'Café',
        stock_actual: 3,
        precio_unitario: 10,
      },
    ])
  })

  it('no presenta el precio de venta como costo del inventario', async () => {
    render(
      <DashboardPage
        query=""
        onRefresh={vi.fn()}
        onOpenModal={vi.fn()}
        updated={false}
        negocioId={1}
        negocio={{ nombre: 'Negocio' }}
        onNavigate={vi.fn()}
      />,
    )

    expect(await screen.findByText('VALOR POTENCIAL DE VENTA')).toBeInTheDocument()
    expect(screen.getByText(/no representa costo contable/i)).toBeInTheDocument()
    expect(screen.queryByText('VALOR DEL INVENTARIO')).not.toBeInTheDocument()
  })
})
