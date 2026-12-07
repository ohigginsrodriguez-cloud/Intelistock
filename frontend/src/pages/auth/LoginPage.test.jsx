import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  activarCuentaInvitacion,
  setCsrfToken,
  validarInvitacionRegistro,
} from '../../routes/api'
import LoginPage from './LoginPage'

vi.mock('../../routes/api', () => ({
  validarInvitacionRegistro: vi.fn(),
  activarCuentaInvitacion: vi.fn(),
  setCsrfToken: vi.fn(),
  obtenerMensajeError: (error, fallback) => error?.message || fallback,
}))

const invitacionValida = {
  valida: true,
  nombre_negocio_sugerido: 'Abarrotes La Esquina',
  expira_en: '2026-12-31T18:00:00Z',
}

describe('LoginPage · invitaciones', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(validarInvitacionRegistro).mockResolvedValue(invitacionValida)
  })

  afterEach(() => {
    window.history.replaceState({}, '', '/')
  })

  it('activa el formulario cuando el token viene en la URL y precarga el negocio sugerido', async () => {
    window.history.replaceState({}, '', '/?invite=token-desde-url')
    render(<LoginPage onLogin={vi.fn()} onInviteActivated={vi.fn()} />)

    expect(screen.getByRole('heading', { name: 'Activar cuenta' })).toBeInTheDocument()
    expect(screen.getByLabelText('Token de invitación')).toHaveValue('token-desde-url')
    await waitFor(() => expect(validarInvitacionRegistro).toHaveBeenCalledWith('token-desde-url'))
    await waitFor(() => expect(screen.getByLabelText('Nombre del negocio')).toHaveValue('Abarrotes La Esquina'))
    expect(screen.getByLabelText('Token de invitación')).toHaveFocus()
  })

  it('muestra un error claro cuando la invitación no es válida o expiró', async () => {
    vi.mocked(validarInvitacionRegistro).mockRejectedValue(new Error('La invitación expiró.'))
    window.history.replaceState({}, '', '/?invite=token-vencido')
    render(<LoginPage onLogin={vi.fn()} onInviteActivated={vi.fn()} />)

    expect(await screen.findByRole('alert')).toHaveTextContent('La invitación expiró.')
    expect(screen.getByRole('button', { name: 'Reintentar validación' })).toBeInTheDocument()
  })

  it('activa la cuenta y entrega la sesión al padre', async () => {
    const sesion = { csrf_token: 'csrf-invitacion', usuario: { username: 'admin' }, negocios: [] }
    const onInviteActivated = vi.fn().mockResolvedValue(undefined)
    vi.mocked(activarCuentaInvitacion).mockResolvedValue(sesion)

    render(<LoginPage onLogin={vi.fn()} onInviteActivated={onInviteActivated} />)

    fireEvent.click(screen.getByRole('button', { name: '¿Tienes una invitación? Activar cuenta' }))
    fireEvent.change(screen.getByLabelText('Token de invitación'), { target: { value: 'token-manual' } })
    fireEvent.change(screen.getByLabelText('Nombre del negocio'), { target: { value: 'Abarrotes' } })
    fireEvent.change(screen.getByLabelText('Usuario'), { target: { value: 'admin' } })
    fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'clave-segura-123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Activar cuenta y entrar' }))

    await waitFor(() => expect(activarCuentaInvitacion).toHaveBeenCalledWith({
      token: 'token-manual',
      nombre_negocio: 'Abarrotes',
      username: 'admin',
      password: 'clave-segura-123',
    }))
    expect(setCsrfToken).toHaveBeenCalledWith('csrf-invitacion')
    await waitFor(() => expect(onInviteActivated).toHaveBeenCalledWith(sesion))
  })
})
