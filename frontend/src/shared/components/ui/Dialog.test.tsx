import { useState } from 'react'
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { Dialog } from './Dialog'

function Harness() {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <button type="button" onClick={() => setOpen(true)}>Abrir</button>
      <Dialog open={open} title="Ajustar existencias" onClose={() => setOpen(false)}
        footer={<button type="button">Guardar</button>}>
        <input aria-label="Cantidad" />
      </Dialog>
    </div>
  )
}

describe('Dialog', () => {
  it('enfoca el primer campo, atrapa el foco, cierra con Escape y devuelve el foco', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const opener = screen.getByRole('button', { name: 'Abrir' })
    await user.click(opener)
    const dialog = screen.getByRole('dialog', { name: 'Ajustar existencias' })
    expect(dialog).toHaveAttribute('aria-modal', 'true')
    expect(screen.getByLabelText('Cantidad')).toHaveFocus()

    await user.tab() // botón Cerrar del encabezado
    await user.tab() // Guardar
    await user.tab() // vuelve al primer elemento enfocable del diálogo
    expect(dialog.contains(document.activeElement)).toBe(true)

    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(opener).toHaveFocus()
  })
})
