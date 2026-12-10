import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OperationalCalendarPage from './OperationalCalendarPage'
import { aplicarCalendarioOperativoLote, confirmarCoberturaHistorica, guardarFechaOperativa, listarCalendarioOperativo, listarCoberturaHistorica } from '../../routes/api'
import { fechaLocalISO, finDeMes } from '../../utils/fecha'

vi.mock('../../routes/api', () => ({
  aplicarCalendarioOperativoLote: vi.fn(),
  listarCalendarioOperativo: vi.fn(),
  listarCoberturaHistorica: vi.fn(),
  guardarFechaOperativa: vi.fn(),
  confirmarCoberturaHistorica: vi.fn(),
}))

describe('OperationalCalendarPage', () => {
  beforeEach(() => {
    vi.mocked(listarCalendarioOperativo).mockResolvedValue([{ fecha: '2026-12-01', estado: 'cerrado', minutos_operativos: null }])
    vi.mocked(listarCoberturaHistorica).mockResolvedValue([{ cobertura_historica_id: 1, fecha_desde: '2026-01-01', fecha_hasta: '2026-01-31' }])
  })

  it('consulta y presenta calendario y cobertura explícita', async () => {
    render(<OperationalCalendarPage negocioId={7} />)
    expect(await screen.findByText('2026-12-01')).toBeInTheDocument()
    expect(screen.getByText('2026-01-01')).toBeInTheDocument()
    expect(screen.getByText('2026-01-31')).toBeInTheDocument()
    expect(screen.getByText('confirmada')).toBeInTheDocument()
    expect(listarCalendarioOperativo).toHaveBeenCalledWith(7, '', '')
  })

  it('consulta el calendario con los filtros integrados en su cabecera', async () => {
    render(<OperationalCalendarPage negocioId={7} />)
    await screen.findByText('2026-12-01')
    const section = screen.getByRole('heading', { name: 'Días configurados' }).closest('section')

    fireEvent.change(within(section).getByLabelText('Desde'), { target: { value: '2026-02-01' } })
    fireEvent.change(within(section).getByLabelText('Hasta'), { target: { value: '2026-02-28' } })
    fireEvent.click(within(section).getByRole('button', { name: 'Consultar' }))

    await waitFor(() => expect(listarCalendarioOperativo).toHaveBeenLastCalledWith(
      7, '2026-02-01', '2026-02-28',
    ))
  })

  it('guarda una fecha sin enviar minutos vacíos', async () => {
    vi.mocked(guardarFechaOperativa).mockResolvedValue({})
    render(<OperationalCalendarPage negocioId={7} />)
    await screen.findByText('2026-12-01')
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-12-02' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar fecha' }))
    await waitFor(() => expect(guardarFechaOperativa).toHaveBeenCalledWith(7, '2026-12-02', { fecha: '2026-12-02', estado: 'abierto' }))
  })

  it('aplica el horario semanal a los próximos 30 días con fecha local', async () => {
    vi.mocked(aplicarCalendarioOperativoLote).mockResolvedValue({ dias_creados: 30, dias_actualizados: 0 })
    render(<OperationalCalendarPage negocioId={7} />)
    await screen.findByText('2026-12-01')

    fireEvent.click(screen.getByRole('button', { name: /Lun: abierto/ }))
    expect(screen.getByRole('button', { name: /Lun: cerrado/ })).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Próximos 30 días' }))
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar horario' }))

    await waitFor(() => expect(aplicarCalendarioOperativoLote).toHaveBeenCalledTimes(1))
    const [negocioId, payload] = vi.mocked(aplicarCalendarioOperativoLote).mock.calls[0]
    expect(negocioId).toBe(7)
    expect(payload.fecha_desde).toBe(fechaLocalISO())
    expect(payload.dias).toHaveLength(7)
    expect(payload.dias[0]).toEqual({ dia_semana: 1, estado: 'cerrado' })
    expect(payload.dias[6]).toEqual({ dia_semana: 7, estado: 'abierto' })
    expect(await screen.findByRole('status')).toHaveTextContent('30 días creados')
    await waitFor(() => expect(listarCalendarioOperativo).toHaveBeenCalledTimes(2))
    expect(listarCalendarioOperativo).toHaveBeenLastCalledWith(7, payload.fecha_desde, payload.fecha_hasta)
  })

  it('ofrece un rango rápido para el mes actual', async () => {
    render(<OperationalCalendarPage negocioId={7} />)
    await screen.findByText('2026-12-01')
    const section = screen.getByRole('heading', { name: 'Horario semanal' }).closest('section')

    fireEvent.click(within(section).getByRole('button', { name: 'Este mes' }))

    expect(within(section).getByLabelText('Desde')).toHaveValue(fechaLocalISO())
    expect(within(section).getByLabelText('Hasta')).toHaveValue(finDeMes(fechaLocalISO()))
  })

  it('confirma la cobertura con el rango indicado', async () => {
    vi.mocked(confirmarCoberturaHistorica).mockResolvedValue({})
    render(<OperationalCalendarPage negocioId={7} />)
    await screen.findByText('2026-12-01')
    const section = screen.getByRole('heading', { name: 'Confirmar días anteriores' }).closest('section')
    fireEvent.change(within(section).getByLabelText('Desde'), { target: { value: '2026-02-01' } })
    fireEvent.change(within(section).getByLabelText('Hasta'), { target: { value: '2026-02-28' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar días' }))
    await waitFor(() => expect(confirmarCoberturaHistorica).toHaveBeenCalledWith(7, { fecha_desde: '2026-02-01', fecha_hasta: '2026-02-28' }))
  })

  it('no envía una cobertura con rango invertido', async () => {
    render(<OperationalCalendarPage negocioId={7} />)
    await screen.findByText('2026-12-01')
    const section = screen.getByRole('heading', { name: 'Confirmar días anteriores' }).closest('section')
    fireEvent.change(within(section).getByLabelText('Desde'), { target: { value: '2026-03-01' } })
    fireEvent.change(within(section).getByLabelText('Hasta'), { target: { value: '2026-02-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar días' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('La fecha inicial no puede ser posterior a la fecha final.')
    expect(confirmarCoberturaHistorica).not.toHaveBeenCalled()
  })
})
