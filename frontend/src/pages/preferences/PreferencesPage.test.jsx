import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import PreferencesPage from './PreferencesPage'
import { listarAuditoria, listarIntegrantes } from '../../routes/api'

vi.mock('../../routes/api', () => ({
  agregarMembresia: vi.fn(),
  cambiarRol: vi.fn(),
  crearIntegrante: vi.fn(),
  listarAuditoria: vi.fn(),
  listarIntegrantes: vi.fn(),
  quitarIntegrante: vi.fn(),
}))

describe('PreferencesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listarIntegrantes).mockResolvedValue([
      { usuario_id: 1, username: 'admin', rol: 'administrador' },
      { usuario_id: 2, username: 'operador', rol: 'usuario' },
    ])
    vi.mocked(listarAuditoria).mockResolvedValue([])
  })

  it('explica el alcance de cada rol en lenguaje sencillo', async () => {
    render(<PreferencesPage negocioId={7} actorRol="administrador" usuarioId={1} />)

    expect(await screen.findByLabelText('Perfil de operador')).toBeInTheDocument()
    expect(screen.getAllByText(/registra ventas actuales/).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('option', { name: 'Administrador' }).length).toBeGreaterThan(0)

    const formSelect = screen.getAllByRole('combobox').at(-1)
    fireEvent.change(formSelect, { target: { value: 'administrador' } })
    expect(screen.getAllByText(/Gestiona catálogo, inventario/).length).toBeGreaterThan(0)
    expect(screen.queryByRole('option', { name: 'Superadministrador' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Superadministrador' })).not.toBeInTheDocument()
    expect(screen.queryByText('Asignar el perfil superadministrador')).not.toBeInTheDocument()
    expect(screen.queryByText('Administrar la suscripción de la plataforma')).not.toBeInTheDocument()
  })

  it('explica el rol superadministrador solo cuando puede asignarlo', async () => {
    render(<PreferencesPage negocioId={7} actorRol="superadministrador" usuarioId={9} />)
    await screen.findByLabelText('Perfil de operador')

    const selects = screen.getAllByRole('combobox')
    const formSelect = selects.at(-1)
    fireEvent.change(formSelect, { target: { value: 'superadministrador' } })
    expect(screen.getAllByText(/gestiona la plataforma/).length).toBeGreaterThan(0)
  })
})
