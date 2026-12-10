import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import HistoricalPage from './HistoricalPage'
import {
  importarVentas, listarProductos, listarVentas, registrarVenta, validarImportacionVentas,
} from '../../routes/api'

vi.mock('../../routes/api', async (importOriginal) => {
  const actual = await importOriginal()
  return {
    ...actual,
    importarVentas: vi.fn(),
    listarProductos: vi.fn(),
    listarVentas: vi.fn(),
    registrarVenta: vi.fn(),
    validarImportacionVentas: vi.fn(),
  }
})

const product = {
  producto_id: 1,
  nombre: 'Café',
  stock_actual: 5,
  precio_unitario: 20,
}

const sale = (id) => ({
  venta_id: id,
  fecha_hora: '2026-01-01T12:00:00Z',
  total: id,
  negocio_id: 1,
})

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
    expect(document.getElementById('sales-panel-manual')).not.toBeVisible()
    expect(document.getElementById('sales-panel-file')).not.toBeVisible()
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'sales-tab-current')

    currentTab.focus()
    fireEvent.keyDown(currentTab, { key: 'End' })

    expect(fileTab).toHaveFocus()
    expect(fileTab).toHaveAttribute('aria-selected', 'true')
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'sales-tab-file')
    expect(document.getElementById('sales-panel-current')).toHaveAttribute('hidden')
    expect(document.getElementById('sales-panel-file')).not.toHaveAttribute('hidden')
    expect(document.getElementById('sales-panel-current')).not.toBeVisible()
    expect(document.getElementById('sales-panel-file')).toBeVisible()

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

  it('navega el historial en páginas de 10 registros', async () => {
    vi.mocked(listarVentas)
      .mockResolvedValueOnce(Array.from({ length: 10 }, (_, index) => sale(index + 1)))
      .mockResolvedValueOnce([sale(51)])
      .mockResolvedValueOnce(Array.from({ length: 10 }, (_, index) => sale(index + 1)))

    render(<HistoricalPage negocioId={1} canImport />)

    expect(await screen.findByText('#1')).toBeInTheDocument()
    expect(listarVentas).toHaveBeenCalledWith(1, 10, 0)
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))

    expect(await screen.findByText('#51')).toBeInTheDocument()
    expect(listarVentas).toHaveBeenLastCalledWith(1, 10, 10)
    expect(screen.getByText('Página 2')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Siguiente' })).toBeDisabled()

    fireEvent.click(screen.getByRole('button', { name: 'Anterior' }))

    await waitFor(() => expect(listarVentas).toHaveBeenLastCalledWith(1, 10, 0))
    expect(await screen.findByText('#1')).toBeInTheDocument()
  })

  it('reinicia la paginación al cambiar de negocio', async () => {
    vi.mocked(listarVentas)
      .mockResolvedValueOnce(Array.from({ length: 10 }, (_, index) => sale(index + 1)))
      .mockResolvedValueOnce([sale(51)])
      .mockResolvedValueOnce([sale(101)])

    const { rerender } = render(<HistoricalPage negocioId={1} canImport />)
    await screen.findByText('#1')
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    await screen.findByText('#51')

    rerender(<HistoricalPage negocioId={2} canImport />)

    expect(await screen.findByText('#101')).toBeInTheDocument()
    expect(listarVentas).toHaveBeenLastCalledWith(2, 10, 0)
    expect(screen.getByText('Página 1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled()
  })

  it('vuelve a la primera página después de registrar o importar ventas', async () => {
    const firstPage = Array.from({ length: 10 }, (_, index) => sale(index + 1))
    vi.mocked(listarVentas)
      .mockResolvedValueOnce(firstPage)
      .mockResolvedValueOnce([sale(51)])
      .mockResolvedValueOnce(Array.from({ length: 10 }, (_, index) => sale(index + 100)))
      .mockResolvedValueOnce([sale(151)])
      .mockResolvedValueOnce([sale(200)])
    vi.mocked(registrarVenta).mockResolvedValue({ venta_id: 100, total: 20 })
    vi.mocked(validarImportacionVentas).mockResolvedValue({
      filas_reconocidas: 1,
      filas_validas: 1,
      filas_omitidas: 0,
      productos_no_reconocidos: [],
      muestra: [],
    })
    vi.mocked(importarVentas).mockResolvedValue({ insertadas: 1, omitidas: 0 })

    const { container } = render(<HistoricalPage negocioId={1} canImport />)
    await screen.findByText('#1')
    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    await screen.findByText('#51')

    const registerButton = screen.getByRole('button', { name: 'Registrar venta' })
    await waitFor(() => expect(registerButton).toBeEnabled())
    fireEvent.click(registerButton)

    expect(await screen.findByText('#100')).toBeInTheDocument()
    expect(listarVentas).toHaveBeenLastCalledWith(1, 10, 0)

    fireEvent.click(screen.getByRole('button', { name: 'Siguiente' }))
    await screen.findByText('#151')
    fireEvent.click(screen.getByRole('tab', { name: 'Importar archivo' }))
    const file = new File(['fecha,producto,cantidad,precio_unitario'], 'ventas.csv', { type: 'text/csv' })
    fireEvent.change(container.querySelector('input[type="file"]'), { target: { files: [file] } })
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar 1 fila' }))

    expect(await screen.findByText('#200')).toBeInTheDocument()
    expect(listarVentas).toHaveBeenLastCalledWith(1, 10, 0)
  })

  it('usa la fecha local del navegador para el máximo de la venta histórica', async () => {
    const hoy = new Date()
    const esperado = [
      hoy.getFullYear(),
      String(hoy.getMonth() + 1).padStart(2, '0'),
      String(hoy.getDate()).padStart(2, '0'),
    ].join('-')
    const utc = vi.spyOn(Date.prototype, 'toISOString')
    render(<HistoricalPage negocioId={1} canImport />)
    fireEvent.click(screen.getByRole('tab', { name: 'Histórico manual' }))

    const input = await screen.findByLabelText(/Fecha/i)
    expect(input).toHaveAttribute('max', esperado)
    expect(utc).not.toHaveBeenCalled()
    utc.mockRestore()
  })
})
