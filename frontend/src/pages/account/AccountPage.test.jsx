import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cambiarContrasena, actualizarSuscripcionNegocio, listarNegociosSuscripcion } from '../../routes/api'
import AccountPage from './AccountPage'

vi.mock('../../routes/api', () => ({
  actualizarSuscripcionNegocio: vi.fn(),
  cambiarContrasena: vi.fn(),
  listarNegociosSuscripcion: vi.fn(),
  obtenerMensajeError: (error, fallback) => error?.message || fallback,
}))

function fillPasswords(current = 'clave-anterior', next = 'nueva-clave-segura') {
  fireEvent.change(screen.getByLabelText('Contraseña actual'), { target: { value: current } })
  fireEvent.change(screen.getByLabelText('Nueva contraseña'), { target: { value: next } })
  fireEvent.change(screen.getByLabelText('Confirmar nueva contraseña'), { target: { value: next } })
}

describe('AccountPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('envía el contrato y limpia las contraseñas después del éxito', async () => {
    vi.mocked(cambiarContrasena).mockResolvedValue({ mensaje: 'Contraseña actualizada.' })
    render(<AccountPage username="persona" />)

    fillPasswords()
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar contraseña' }))

    await waitFor(() => expect(cambiarContrasena).toHaveBeenCalledWith({
      current_password: 'clave-anterior',
      new_password: 'nueva-clave-segura',
      new_password_confirmation: 'nueva-clave-segura',
    }))
    expect(await screen.findByRole('status')).toHaveTextContent('Contraseña actualizada.')
    expect(screen.getByLabelText('Contraseña actual')).toHaveValue('')
    expect(screen.getByLabelText('Nueva contraseña')).toHaveValue('')
    expect(screen.getByLabelText('Confirmar nueva contraseña')).toHaveValue('')
  })

  it('no envía contraseñas que no coinciden', () => {
    render(<AccountPage username="persona" />)

    fillPasswords()
    fireEvent.change(screen.getByLabelText('Confirmar nueva contraseña'), { target: { value: 'otra-clave-segura' } })
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar contraseña' }))

    expect(screen.getByRole('alert')).toHaveTextContent('no coinciden')
    expect(cambiarContrasena).not.toHaveBeenCalled()
  })

  it('presenta el error del backend sin limpiar las contraseñas', async () => {
    vi.mocked(cambiarContrasena).mockRejectedValue(new Error('La contraseña actual es incorrecta.'))
    render(<AccountPage username="persona" />)

    fillPasswords()
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar contraseña' }))

    expect(await screen.findByRole('alert')).toHaveTextContent('La contraseña actual es incorrecta.')
    expect(screen.getByLabelText('Contraseña actual')).toHaveValue('clave-anterior')
  })

  it('muestra la gestión de suscripciones solo al superadministrador', async () => {
    vi.mocked(listarNegociosSuscripcion).mockResolvedValue([
      {
        negocio_id: 1,
        nombre: 'Negocio propio',
        estado_suscripcion: 'activo',
        suscripcion_vence_el: null,
        acceso_habilitado: true,
        total_productos: 4,
        total_usuarios: 2,
        total_ventas: 9,
      },
    ])
    vi.mocked(actualizarSuscripcionNegocio).mockResolvedValue({})

    const { rerender } = render(<AccountPage username="persona" />)
    expect(screen.queryByRole('heading', { name: 'Suscripciones de negocios' })).not.toBeInTheDocument()

    rerender(<AccountPage username="persona" canManageSubscriptions />)
    expect(await screen.findByText('Negocio propio')).toBeInTheDocument()
    expect(screen.getByText('4 productos · 2 usuarios · 9 ventas')).toBeInTheDocument()

    vi.spyOn(window, 'confirm').mockReturnValue(true)
    fireEvent.click(screen.getByRole('button', { name: 'Suspender' }))
    await waitFor(() => expect(actualizarSuscripcionNegocio).toHaveBeenCalledWith(1, {
      estado_suscripcion: 'suspendido',
    }))
  })

  it('no suspende un negocio si se cancela la confirmación', async () => {
    vi.mocked(listarNegociosSuscripcion).mockResolvedValue([
      {
        negocio_id: 1,
        nombre: 'Negocio propio',
        estado_suscripcion: 'activo',
        suscripcion_vence_el: null,
        acceso_habilitado: true,
        total_productos: 4,
        total_usuarios: 2,
        total_ventas: 9,
      },
    ])
    vi.spyOn(window, 'confirm').mockReturnValue(false)

    render(<AccountPage username="persona" canManageSubscriptions />)
    expect(await screen.findByText('Negocio propio')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Suspender' }))
    expect(window.confirm).toHaveBeenCalled()
    expect(actualizarSuscripcionNegocio).not.toHaveBeenCalled()
  })
})
