import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  actualizarSuscripcionNegocio,
  crearInvitacionRegistro,
  listarNegociosSuscripcion,
} from '../../routes/api'
import PlatformAdminPage from './PlatformAdminPage'

vi.mock('../../routes/api', () => ({
  actualizarSuscripcionNegocio: vi.fn(),
  crearInvitacionRegistro: vi.fn(),
  listarNegociosSuscripcion: vi.fn(),
  obtenerMensajeError: (error, fallback) => error?.message || fallback,
}))

const negocios = [
  {
    negocio_id: 1,
    nombre: 'Negocio propio',
    estado_suscripcion: 'activo',
    suscripcion_vence_el: '2026-12-31',
    acceso_habilitado: true,
    total_productos: 4,
    total_usuarios: 2,
    total_ventas: 9,
  },
  {
    negocio_id: 2,
    nombre: 'Negocio suspendido',
    estado_suscripcion: 'suspendido',
    suscripcion_vence_el: null,
    acceso_habilitado: false,
    total_productos: 1,
    total_usuarios: 1,
    total_ventas: 3,
  },
]

describe('PlatformAdminPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listarNegociosSuscripcion).mockResolvedValue(negocios)
    vi.mocked(actualizarSuscripcionNegocio).mockResolvedValue({})
    vi.mocked(crearInvitacionRegistro).mockResolvedValue({
      token: 'token-demo',
      expira_en: '2026-12-31T12:00:00Z',
    })
  })

  it('resume los KPI y lista los negocios con su vigencia', async () => {
    render(<PlatformAdminPage />)

    expect(await screen.findByText('Negocio propio')).toBeInTheDocument()
    expect(screen.getByText('Negocio suspendido')).toBeInTheDocument()
    expect(screen.getByText('4 productos · 2 usuarios · 9 ventas')).toBeInTheDocument()
    expect(screen.getByText('Negocios totales').closest('article')).toHaveTextContent('2')
    expect(screen.getByText('Activos').closest('article')).toHaveTextContent('1')
    expect(screen.getByText('Suspendidos / por vencer').closest('article')).toHaveTextContent('1')
    expect(screen.getByDisplayValue('2026-12-31')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Suspender' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Activar' })).toBeInTheDocument()
  })

  it('genera una invitación desde la vista de plataforma', async () => {
    render(<PlatformAdminPage />)

    fireEvent.change(screen.getByLabelText(/Nombre del negocio sugerido/), {
      target: { value: 'Abarrotes La Esquina' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Generar invitación' }))

    await waitFor(() => expect(crearInvitacionRegistro).toHaveBeenCalledWith({
      nombre_negocio_sugerido: 'Abarrotes La Esquina',
    }))
    const enlace = new URL('/', window.location.origin)
    enlace.searchParams.set('invite', 'token-demo')
    expect(await screen.findByLabelText('Enlace de invitación')).toHaveValue(enlace.toString())
  })

  it('suspende un negocio después de confirmar y refresca el listado', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    const onUpdated = vi.fn()
    render(<PlatformAdminPage onUpdated={onUpdated} />)

    await screen.findByText('Negocio propio')
    fireEvent.click(screen.getByRole('button', { name: 'Suspender' }))

    await waitFor(() => expect(actualizarSuscripcionNegocio).toHaveBeenCalledWith(1, {
      estado_suscripcion: 'suspendido',
    }))
    await waitFor(() => expect(listarNegociosSuscripcion).toHaveBeenCalledTimes(2))
    expect(onUpdated).toHaveBeenCalled()
  })

  it('no suspende un negocio si se cancela la confirmación', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<PlatformAdminPage />)

    await screen.findByText('Negocio propio')
    fireEvent.click(screen.getByRole('button', { name: 'Suspender' }))

    expect(window.confirm).toHaveBeenCalled()
    expect(actualizarSuscripcionNegocio).not.toHaveBeenCalled()
  })
})
