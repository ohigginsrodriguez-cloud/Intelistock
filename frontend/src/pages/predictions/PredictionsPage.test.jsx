import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PredictionsPage from './PredictionsPage'
import { listarProductos, obtenerPrediccion } from '../../routes/api'

vi.mock('../../routes/api', () => ({
  consultarEntrenamiento: vi.fn(),
  entrenarConDatosGuardados: vi.fn(),
  listarProductos: vi.fn(),
  normalizarProducto: (producto) => ({
    id: String(producto.producto_id),
    backendId: producto.producto_id,
    name: producto.nombre,
  }),
  obtenerPrediccion: vi.fn(),
  ultimoEntrenamiento: vi.fn(),
}))

describe('PredictionsPage', () => {
  beforeEach(() => {
    vi.mocked(listarProductos).mockResolvedValue([
      { producto_id: 3, nombre: 'Café' },
    ])
    vi.mocked(obtenerPrediccion).mockResolvedValue({
      producto_id: '3',
      horizonte_dias: 15,
      unidad_horizonte: 'operativo',
      cantidad_estimada: 42,
      confianza: 'media',
      metodo_usado: 'fallback_suavizado',
    })
  })

  it('solicita y presenta explícitamente un horizonte operativo', async () => {
    render(<PredictionsPage negocioId={7} canTrain={false} />)
    await screen.findByRole('option', { name: 'Café' })

    fireEvent.click(screen.getByRole('button', { name: 'Calcular predicción' }))

    await waitFor(() => expect(obtenerPrediccion).toHaveBeenCalledWith(7, {
      producto_id: '3',
      horizonte_dias: '15',
      unidad_horizonte: 'operativo',
    }))
    expect(await screen.findByText(/15 días operativos/)).toBeInTheDocument()
  })

  it('no presenta cero demanda cuando faltan datos', async () => {
    vi.mocked(obtenerPrediccion).mockResolvedValue({
      producto_id: '3',
      horizonte_dias: 15,
      unidad_horizonte: 'operativo',
      cantidad_estimada: 0,
      confianza: 'sin_datos',
      metodo_usado: 'ninguno',
    })
    render(<PredictionsPage negocioId={7} canTrain={false} />)
    await screen.findByRole('option', { name: 'Café' })
    fireEvent.click(screen.getByRole('button', { name: 'Calcular predicción' }))

    expect(await screen.findByRole('heading', { name: 'Datos insuficientes' })).toBeInTheDocument()
    expect(screen.queryByText('unidades estimadas')).not.toBeInTheDocument()
  })
})
