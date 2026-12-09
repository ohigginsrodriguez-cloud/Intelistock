import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PredictionsPage from './PredictionsPage'
import {
  consultarEntrenamiento, estadoHistorico, listarProductos, obtenerPrediccion,
  predecirTodos, ultimoEntrenamiento,
} from '../../routes/api'
import { descargarCsv, imprimirReporte } from '../../utils/exportReport'
import { cantidadEntera } from '../../utils/predictions'

vi.mock('../../routes/api', () => ({
  consultarEntrenamiento: vi.fn(),
  entrenarConDatosGuardados: vi.fn(),
  estadoHistorico: vi.fn(),
  listarProductos: vi.fn(),
  normalizarProducto: (producto) => ({
    id: String(producto.producto_id),
    backendId: producto.producto_id,
    name: producto.nombre,
  }),
  obtenerPrediccion: vi.fn(),
  predecirTodos: vi.fn(),
  ultimoEntrenamiento: vi.fn(),
}))

vi.mock('../../utils/exportReport', () => ({
  descargarCsv: vi.fn(),
  imprimirReporte: vi.fn(),
}))

const estadoCompleto = {
  puede_entrenar: true,
  razon: null,
  advertencia: null,
  dias_historial: 45,
  productos_activos: 3,
  dias_minimo: 30,
  dias_recomendado: 90,
  cobertura_confirmada: true,
  fechas_futuras_operativas: 15,
  fechas_futuras_requeridas: 15,
  puede_predecir_operativo: true,
  motivos: [],
}

describe('PredictionsPage', () => {
  beforeEach(() => {
    vi.mocked(listarProductos).mockResolvedValue([
      { producto_id: 3, nombre: 'Café' },
    ])
    vi.mocked(estadoHistorico).mockResolvedValue(estadoCompleto)
    vi.mocked(obtenerPrediccion).mockResolvedValue({
      producto_id: '3',
      horizonte_dias: 15,
      unidad_horizonte: 'calendario',
      cantidad_estimada: 42,
      confianza: 'media',
      metodo_usado: 'fallback_suavizado',
    })
  })

  it('usa días calendario por defecto para predecir sin depender del calendario operativo', async () => {
    render(<PredictionsPage negocioId={7} canTrain={false} />)
    await screen.findByRole('option', { name: 'Café' })

    fireEvent.click(screen.getByRole('button', { name: 'Calcular predicción' }))

    await waitFor(() => expect(obtenerPrediccion).toHaveBeenCalledWith(7, {
      producto_id: '3',
      horizonte_dias: '15',
      unidad_horizonte: 'calendario',
    }))
    expect(await screen.findByText(/15 días calendario/)).toBeInTheDocument()
  })

  it('redondea la demanda a enteros y evita nombres técnicos en la vista principal', async () => {
    vi.mocked(obtenerPrediccion).mockResolvedValue({
      producto_id: '3',
      horizonte_dias: 15,
      unidad_horizonte: 'calendario',
      cantidad_estimada: 44.5,
      confianza: 'media',
      metodo_usado: 'fallback_suavizado',
    })
    render(<PredictionsPage negocioId={7} canTrain={false} />)
    await screen.findByRole('option', { name: 'Café' })

    fireEvent.click(screen.getByRole('button', { name: 'Calcular predicción' }))

    expect(await screen.findByText('45')).toBeInTheDocument()
    expect(screen.queryByText(/44\.5/)).not.toBeInTheDocument()
    expect(screen.getByText('Media')).toBeInTheDocument()
    expect(screen.getByText('Estimación inicial con historial corto')).toBeInTheDocument()
    expect(screen.queryByText('fallback_suavizado')).not.toBeInTheDocument()
  })

  it('cantidadEntera distingue valores vacíos y corrige precisión flotante', () => {
    expect(cantidadEntera(null)).toBeNull()
    expect(cantidadEntera('')).toBeNull()
    expect(cantidadEntera(undefined)).toBeNull()
    expect(cantidadEntera('abc')).toBeNull()
    expect(cantidadEntera(0)).toBe(0)
    expect(cantidadEntera('2.0000001')).toBe(2)
    expect(cantidadEntera(2.0000000001)).toBe(2)
    expect(cantidadEntera(44.5)).toBe(45)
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

  it('muestra los motivos accionables del estado y distingue ambos bloqueos', async () => {
    vi.mocked(estadoHistorico).mockResolvedValue({
      ...estadoCompleto,
      puede_entrenar: false,
      puede_predecir_operativo: false,
      cobertura_confirmada: false,
      dias_historial: 12,
      fechas_futuras_operativas: 4,
      motivos: [
        'Confirma la cobertura histórica desde Ventas.',
        'Abre al menos 11 fechas futuras en el calendario operativo.',
      ],
    })
    render(<PredictionsPage negocioId={7} canTrain={false} />)
    fireEvent.click(await screen.findByRole('button', { name: 'Ver detalles técnicos' }))

    expect(await screen.findByText('Confirma la cobertura histórica desde Ventas.')).toBeInTheDocument()
    expect(screen.getByText('Abre al menos 11 fechas futuras en el calendario operativo.')).toBeInTheDocument()
    expect(screen.getByText('Bloqueado para entrenar')).toBeInTheDocument()
    expect(screen.getByText('Bloqueado en modo operativo')).toBeInTheDocument()
    expect(screen.getByText('Cobertura confirmada').nextElementSibling).toHaveTextContent('No')
    expect(screen.queryByText('Datos insuficientes')).not.toBeInTheDocument()
    expect(await screen.findByRole('option', { name: 'Café' })).toBeInTheDocument()
  })

  it('mantiene la página usable cuando falla el diagnóstico', async () => {
    vi.mocked(estadoHistorico).mockRejectedValueOnce(new Error('No se pudo leer el estado'))
    render(<PredictionsPage negocioId={7} canTrain={false} />)

    expect(await screen.findByText(/No se pudo revisar el diagnóstico/)).toBeInTheDocument()
    expect(await screen.findByRole('option', { name: 'Café' })).toBeInTheDocument()
  })

  it('calcula todos los productos, ordena la tabla y exporta el resultado', async () => {
    vi.mocked(predecirTodos).mockResolvedValue({
      resultados: [
        {
          producto_id: 3, nombre: 'Café', stock_actual: 8, cantidad_estimada: 10,
          confianza: 'media', metodo_usado: 'fallback_suavizado', estado: 'ok', motivo: null,
        },
        {
          producto_id: 4, nombre: 'Sin historial', stock_actual: 2, cantidad_estimada: 0,
          confianza: 'sin_datos', metodo_usado: 'ninguno', estado: 'sin_datos',
          motivo: 'No hay ventas históricas suficientes para este producto.',
        },
        {
          producto_id: 5, nombre: 'Azúcar', stock_actual: 20, cantidad_estimada: 25,
          confianza: 'alta', metodo_usado: 'modelo', estado: 'ok', motivo: null,
        },
      ],
      total: 3,
      omitidos: 0,
      limit: 100,
    })
    render(<PredictionsPage negocioId={7} canTrain={false} />)
    await screen.findByRole('option', { name: 'Café' })

    fireEvent.change(screen.getByLabelText('Producto'), { target: { value: 'all' } })
    fireEvent.click(screen.getByRole('button', { name: 'Calcular todos los productos' }))

    await waitFor(() => expect(predecirTodos).toHaveBeenCalledWith(7, {
      horizonte_dias: '15',
      unidad_horizonte: 'calendario',
    }))
    const table = await screen.findByRole('table')
    const rows = within(table).getAllByRole('row')
    expect(within(rows[3]).getByText(/No hay ventas históricas suficientes/)).toBeInTheDocument()
    expect(within(rows[1]).getByRole('rowheader')).toHaveTextContent('Azúcar')
    expect(within(rows[2]).getByRole('rowheader')).toHaveTextContent('Café')
    expect(within(rows[3]).getByRole('rowheader')).toHaveTextContent('Sin historial')
    expect(within(rows[3]).getByText('—')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }))
    expect(descargarCsv).toHaveBeenCalledWith(
      'predicciones_todos_7.csv',
      ['Producto', 'Demanda estimada', 'Confianza', 'Base del cálculo', 'Stock actual', 'Estado / motivo'],
      expect.arrayContaining([expect.arrayContaining(['Azúcar', 25])]),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Imprimir / PDF' }))
    expect(imprimirReporte).toHaveBeenCalled()
  })

  it('recarga el diagnóstico cuando el entrenamiento pasa a completado', async () => {
    vi.mocked(ultimoEntrenamiento).mockResolvedValue({ trabajo_id: 9, estado: 'ejecutando' })
    vi.mocked(consultarEntrenamiento).mockResolvedValue({ trabajo_id: 9, estado: 'completado' })
    const intervalo = vi.spyOn(globalThis, 'setInterval')
      .mockImplementation((fn) => { Promise.resolve().then(fn); return 1 })
    const limpiar = vi.spyOn(globalThis, 'clearInterval').mockImplementation(() => {})

    render(<PredictionsPage negocioId={1} canTrain />)
    await waitFor(() => expect(consultarEntrenamiento).toHaveBeenCalledWith(9))
    await waitFor(() => expect(estadoHistorico).toHaveBeenCalledTimes(2))
    intervalo.mockRestore()
    limpiar.mockRestore()
  })
})
