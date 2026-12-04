import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import OperationalCalendarPage from './OperationalCalendarPage'
import { confirmarCoberturaHistorica, guardarFechaOperativa, listarCalendarioOperativo, listarCoberturaHistorica } from '../../routes/api'

vi.mock('../../routes/api', () => ({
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
    expect(screen.getByText('2026-01-01 — 2026-01-31')).toBeInTheDocument()
    expect(listarCalendarioOperativo).toHaveBeenCalledWith(7, '', '')
  })

  it('guarda una fecha sin enviar minutos vacíos', async () => {
    vi.mocked(guardarFechaOperativa).mockResolvedValue({})
    render(<OperationalCalendarPage negocioId={7} />)
    await screen.findByText('2026-12-01')
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-12-02' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar fecha' }))
    await waitFor(() => expect(guardarFechaOperativa).toHaveBeenCalledWith(7, '2026-12-02', { fecha: '2026-12-02', estado: 'abierto' }))
  })

  it('confirma la cobertura con el rango indicado', async () => {
    vi.mocked(confirmarCoberturaHistorica).mockResolvedValue({})
    render(<OperationalCalendarPage negocioId={7} />)
    await screen.findByText('2026-12-01')
    const section = screen.getByRole('heading', { name: 'Confirmar rango' }).closest('section')
    fireEvent.change(within(section).getByLabelText('Desde'), { target: { value: '2026-02-01' } })
    fireEvent.change(within(section).getByLabelText('Hasta'), { target: { value: '2026-02-28' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cobertura' }))
    await waitFor(() => expect(confirmarCoberturaHistorica).toHaveBeenCalledWith(7, { fecha_desde: '2026-02-01', fecha_hasta: '2026-02-28' }))
  })

  it('no envía una cobertura con rango invertido', async () => {
    render(<OperationalCalendarPage negocioId={7} />)
    await screen.findByText('2026-12-01')
    const section = screen.getByRole('heading', { name: 'Confirmar rango' }).closest('section')
    fireEvent.change(within(section).getByLabelText('Desde'), { target: { value: '2026-03-01' } })
    fireEvent.change(within(section).getByLabelText('Hasta'), { target: { value: '2026-02-01' } })
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cobertura' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('La fecha inicial no puede ser posterior a la fecha final.')
    expect(confirmarCoberturaHistorica).not.toHaveBeenCalled()
  })
})
