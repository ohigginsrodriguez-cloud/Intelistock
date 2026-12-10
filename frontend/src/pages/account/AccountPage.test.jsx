import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { cambiarContrasena } from '../../routes/api'
import AccountPage from './AccountPage'

vi.mock('../../routes/api', () => ({
  cambiarContrasena: vi.fn(),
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

  it('muestra solo la cuenta personal sin administración de plataforma', () => {
    render(<AccountPage username="persona" />)

    expect(screen.getByText('CUENTA ACTIVA')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'persona' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Define una nueva contraseña' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Invitar nuevo negocio' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Negocios y suscripciones' })).not.toBeInTheDocument()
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
})
