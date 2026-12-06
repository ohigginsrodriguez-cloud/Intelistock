import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import Sidebar from './Sidebar'

const auth = {
  usuario: { username: 'persona' },
  negocios: [{ negocio_id: 1, nombre: 'Negocio' }],
}

function renderSidebar(role, onNavigate = vi.fn()) {
  render(
    <Sidebar
      activeView="Resumen"
      onNavigate={onNavigate}
      open={false}
      onClose={vi.fn()}
      auth={auth}
      negocio={{ negocio_id: 1, nombre: 'Negocio', rol: role }}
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
  })
})
