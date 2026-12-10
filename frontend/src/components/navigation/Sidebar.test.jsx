import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import Sidebar from './Sidebar'

const auth = {
  usuario: { username: 'persona' },
  negocios: [{ negocio_id: 1, nombre: 'Negocio' }],
}

function renderSidebar(role, onNavigate = vi.fn(), options = {}) {
  render(
    <Sidebar
      activeView={options.activeView || 'Resumen'}
      onNavigate={onNavigate}
      open={false}
      onClose={vi.fn()}
      auth={options.auth || auth}
      negocio={role ? { negocio_id: 1, nombre: 'Negocio', rol: role } : null}
      onBusinessChange={vi.fn()}
      onLogout={vi.fn()}
    />,
  )
  return onNavigate
}

describe('Sidebar', () => {
  it('oculta la administración a usuarios operativos', () => {
    const onNavigate = renderSidebar('usuario')

    expect(screen.queryByText('Productos')).not.toBeInTheDocument()
    expect(screen.queryByText('Integrantes')).not.toBeInTheDocument()
    expect(screen.queryByText('Calendario operativo')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Mi cuenta' }))
    expect(onNavigate).toHaveBeenCalledWith('Mi cuenta')
  })

  it('muestra la administración y navega para administradores', () => {
    const onNavigate = renderSidebar('administrador')

    fireEvent.click(screen.getByRole('button', { name: 'Calendario operativo' }))

    expect(onNavigate).toHaveBeenCalledWith('Calendario operativo')
    expect(screen.getByText('Productos')).toBeInTheDocument()
    expect(screen.getByText('Integrantes')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Mi cuenta' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Administración' })).not.toBeInTheDocument()
  })

  it('muestra Plataforma solo al superadministrador', () => {
    const superAuth = { ...auth, es_superadministrador: true }
    const onNavigate = renderSidebar('administrador', vi.fn(), { auth: superAuth })

    fireEvent.click(screen.getByRole('button', { name: 'Administración' }))

    expect(onNavigate).toHaveBeenCalledWith('Plataforma')
    expect(screen.getByText('Plataforma')).toBeInTheDocument()
  })

  it('permite entrar a Plataforma sin un negocio activo', () => {
    const superAuth = { usuario: { username: 'super' }, negocios: [], es_superadministrador: true }
    const onNavigate = renderSidebar(null, vi.fn(), { auth: superAuth, activeView: 'Plataforma' })

    expect(screen.queryByRole('button', { name: 'Resumen' })).not.toBeInTheDocument()
    expect(screen.getByText('Superadministración')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Administración' })).toHaveAttribute('aria-current', 'page')
    fireEvent.click(screen.getByRole('button', { name: 'Administración' }))
    expect(onNavigate).toHaveBeenCalledWith('Plataforma')
  })
})
