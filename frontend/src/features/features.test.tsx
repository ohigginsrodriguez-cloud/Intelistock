import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { mockApi, renderApp, session, sessionRoute } from '@/test/harness'

afterEach(() => vi.unstubAllGlobals())

const emptySchedule = { vigente: null, programados: [], anteriores: [] }

describe('horario semanal', () => {
  it('no preselecciona días abiertos y exige elegir cada día', async () => {
    const calls = mockApi([
      sessionRoute(session()),
      { path: /\/horario-semanal$/, respond: emptySchedule },
      { path: /\/calendario-efectivo$/, respond: [] },
      { path: /\/calendario-operativo\/redundantes$/, respond: { total: 0 } },
    ])
    const user = userEvent.setup()
    renderApp('/app/1/configuracion/horario')
    expect(await screen.findByText('Aún no hay horario habitual')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Configurar horario' }))
    const monday = screen.getByRole('combobox', { name: 'Estado del lunes' })
    expect(monday).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Guardar horario' }))
    expect(screen.getAllByText('Elige si abre o cierra.')).toHaveLength(7)
    expect(calls.some((call) => call.method === 'PUT')).toBe(false)
  })
})

describe('predicciones', () => {
  it('habla de suficiencia de historial, no de confianza, y no recomienda compras', async () => {
    mockApi([
      sessionRoute(session({ negocios: [{ negocio_id: 1, nombre: 'N', rol: 'usuario', estado_suscripcion: 'activo', suscripcion_vence_el: null }] })),
      {
        path: /^\/ml\/estado$/,
        respond: {
          puede_entrenar: true, razon: null, advertencia: null, dias_historial: 60, productos_activos: 1,
          productos_entrenables: 1, dias_minimo: 30, dias_recomendado: 90, cobertura_confirmada: true,
          fechas_futuras_operativas: 20, fechas_futuras_requeridas: 15, puede_predecir_operativo: true, motivos: [],
        },
      },
      {
        method: 'POST', path: /^\/ml\/predecir-todos$/,
        respond: {
          total: 1, omitidos: 0, limit: 200,
          resultados: [{
            producto_id: 1, nombre: 'Café', stock_actual: 5, cantidad_estimada: 12.2, metodo_usado: 'media_movil',
            estado: 'ok', motivo: null, observaciones: 60, suficiencia_historial: 'amplia', error_promedio_diario: 1.5,
          }],
        },
      },
    ])
    const user = userEvent.setup()
    renderApp('/app/1/predicciones')
    const row = (await screen.findByText('Café')).closest('tr') as HTMLElement
    expect(within(row).getByText('13 u.')).toBeInTheDocument()
    expect(within(row).getByText('Historial amplio')).toBeInTheDocument()
    expect(screen.queryByText(/confianza/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Actualizar predicciones' })).not.toBeInTheDocument()
    await user.click(within(row).getByRole('button', { name: 'Café' }))
    expect(await screen.findByText(/no una recomendación de compra/)).toBeInTheDocument()
    expect(screen.getByText(/supera tus existencias por 8 unidades/)).toBeInTheDocument()
  })
})

describe('historial de ventas', () => {
  it('pagina en el servidor, conserva filtros en la URL y exporta todas las ventas filtradas', async () => {
    const calls = mockApi([
      sessionRoute(session()),
      {
        path: /^\/ventas\/$/,
        headers: { 'X-Total-Count': '60' },
        respond: [{
          venta_id: 9, negocio_id: 1, fecha_hora: '2026-12-09T18:00:00', fecha_local: '2026-12-09', total: '10.00',
          tipo_venta: 'actual', origen: 'caja', estado: 'vigente', anulada_en: null, anulada_por: null,
          anulada_por_nombre: null, motivo_anulacion: null, registrada_por: 7, registrada_por_nombre: 'persona',
          importacion_id: null, lineas: 1, unidades: 2,
        }],
      },
      { path: /^\/ventas\/exportar$/, respond: 'csv' },
    ])
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }))
    const user = userEvent.setup()
    const { router } = renderApp('/app/1/ventas?origen=caja')
    expect(await screen.findByText('#9')).toBeInTheDocument()
    expect(screen.getByText(/60 ventas con los filtros aplicados/)).toBeInTheDocument()
    expect(calls.find((call) => call.path.startsWith('/ventas/?'))?.path).toContain('origen=caja')

    await user.click(screen.getByRole('button', { name: 'Siguiente' }))
    expect(router.state.location.search).toContain('offset=25')

    await user.click(screen.getByRole('button', { name: 'Exportar CSV' }))
    const exported = calls.find((call) => call.path.startsWith('/ventas/exportar'))
    expect(exported?.path).toContain('origen=caja')
    expect(exported?.path).not.toContain('limit=')
  })
})
