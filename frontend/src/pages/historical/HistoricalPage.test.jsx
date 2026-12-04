import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import HistoricalPage from './HistoricalPage'
import { listarProductos, listarVentas } from '../../routes/api'

vi.mock('../../routes/api', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    listarProductos: vi.fn(),
    listarVentas: vi.fn(),
  }
})

const product = {
  producto_id: 1,
  nombre: 'Café',
  stock_actual: 5,
  precio_unitario: 20,
}

describe('HistoricalPage', () => {
  beforeEach(() => {
    vi.mocked(listarProductos).mockResolvedValue([product])
    vi.mocked(listarVentas).mockResolvedValue([])
  })

  it('asocia tabs y paneles y permite navegar con el teclado', async () => {
    render(<HistoricalPage negocioId={1} canImport />)

    const currentTab = screen.getByRole('tab', { name: 'Venta actual' })
    const manualTab = screen.getByRole('tab', { name: 'Histórico manual' })
    const fileTab = screen.getByRole('tab', { name: 'Importar archivo' })

    await waitFor(() => expect(currentTab).toHaveAttribute('aria-controls', 'sales-panel-current'))
    expect(document.getElementById(manualTab.getAttribute('aria-controls'))).toHaveAttribute('hidden')
    expect(document.getElementById(fileTab.getAttribute('aria-controls'))).toHaveAttribute('hidden')
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'sales-tab-current')

    currentTab.focus()
    fireEvent.keyDown(currentTab, { key: 'End' })

    expect(fileTab).toHaveFocus()
    expect(fileTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'sales-tab-file')
    expect(document.getElementById('sales-panel-current')).toHaveAttribute('hidden')
    expect(document.getElementById('sales-panel-file')).not.toHaveAttribute('hidden')

    fireEvent.keyDown(fileTab, { key: 'ArrowRight' })
    expect(currentTab).toHaveFocus()
    expect(currentTab).toHaveAttribute('aria-selected', 'true')
    expect(manualTab).toHaveAttribute('tabindex', '-1')
  })

  it('oculta las opciones históricas para usuarios sin permiso de importación', async () => {
    render(<HistoricalPage negocioId={1} canImport={false} />)

    await waitFor(() => expect(listarProductos).toHaveBeenCalledWith(1))
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Registrar venta' })).toBeInTheDocument()
  })

  it('anuncia el error de carga del historial', async () => {
    vi.mocked(listarVentas).mockRejectedValueOnce(new Error('No se pudo conectar'))

    render(<HistoricalPage negocioId={1} canImport />)

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo conectar')
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeInTheDocument()
  })
})
