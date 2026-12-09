import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import ProductPicker from './ProductPicker'

const productos = [
  { producto_id: 1, nombre: 'Café molido', stock_actual: 5 },
  { producto_id: 2, nombre: 'Azúcar', stock_actual: 9 },
  { producto_id: 3, nombre: 'Café en grano', stock_actual: 0 },
]

describe('ProductPicker', () => {
  it('filtra por nombre y permite elegir con el teclado', () => {
    const onChange = vi.fn()
    const { rerender } = render(<ProductPicker products={productos} ariaLabel="Producto de prueba" onChange={onChange} />)

    const input = screen.getByRole('combobox', { name: 'Producto de prueba' })
    fireEvent.focus(input)
    expect(screen.getAllByRole('option')).toHaveLength(3)

    fireEvent.change(input, { target: { value: 'azucar' } })
    expect(screen.getAllByRole('option')).toHaveLength(1)

    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onChange).toHaveBeenCalledWith('2')
    rerender(<ProductPicker products={productos} ariaLabel="Producto de prueba" onChange={onChange} value="2" />)
    expect(input).toHaveValue('Azúcar')
  })

  it('busca por SKU y excluye productos ya usados', () => {
    const onChange = vi.fn()
    render(
      <ProductPicker
        products={productos}
        ariaLabel="Producto de prueba"
        onChange={onChange}
        disabledIds={['2']}
        value="1"
      />,
    )

    const input = screen.getByRole('combobox', { name: 'Producto de prueba' })
    fireEvent.focus(input)
    const opciones = screen.getAllByRole('option').map((option) => option.textContent)
    expect(opciones.join(' ')).not.toContain('Azúcar')
    expect(opciones.join(' ')).toContain('Café en grano')

    fireEvent.change(input, { target: { value: 'PROD-3' } })
    expect(screen.getAllByRole('option')).toHaveLength(1)
    fireEvent.click(screen.getByRole('option', { name: /Café en grano/ }))
    expect(onChange).toHaveBeenCalledWith('3')
  })
})
