import { useState } from 'react'
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import Modal from './Modal'

function ModalHarness() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <main>
        <button type="button" onClick={() => setOpen(true)}>Abrir detalles</button>
      </main>
      {open && <Modal title="Detalles" onClose={() => setOpen(false)}>Contenido</Modal>}
    </>
  )
}

it('aísla el fondo y devuelve el foco al activador al cerrarse', () => {
  render(<ModalHarness />)
  const opener = screen.getByRole('button', { name: 'Abrir detalles' })

  opener.focus()
  fireEvent.click(opener)

  expect(document.querySelector('main')).toHaveAttribute('aria-hidden', 'true')
  expect(document.querySelector('main')).toHaveProperty('inert', true)
  expect(screen.getByRole('button', { name: 'Cerrar modal' })).toHaveFocus()

  fireEvent.click(screen.getByRole('button', { name: 'Cerrar modal' }))
  expect(opener).toHaveFocus()
  expect(document.querySelector('main')).not.toHaveAttribute('aria-hidden')
})
