import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ProductsPage from './ProductsPage'
import {
  ajustarInventario, crearProducto, darBajaProducto, editarProducto,
  listarMovimientosProducto, listarProductos, registrarEntrada,
} from '../../routes/api'

vi.mock('../../routes/api', () => ({
  ajustarInventario: vi.fn(),
  crearProducto: vi.fn(),
  darBajaProducto: vi.fn(),
  editarProducto: vi.fn(),
  listarMovimientosProducto: vi.fn(),
  listarProductos: vi.fn(),
  obtenerMensajeError: (error, fallback) => error?.message || fallback,
  registrarEntrada: vi.fn(),
}))

const products = [
  {
    producto_id: 1,
    nombre: 'Café',
    precio_unitario: 120,
    stock_actual: 5,
    activo: true,
  },
  {
    producto_id: 2,
    nombre: 'Té fuera de catálogo',
    precio_unitario: 80,
    stock_actual: 8,
    activo: false,
    motivo_baja: 'Fuera de temporada',
  },
]

function productRow(name) {
  return screen.getByText(name).closest('.product-admin-row')
}

function operationForm(heading) {
  return screen.getByRole('heading', { name: heading }).closest('section').querySelector('form')
}

function openMenu(row, name) {
  fireEvent.click(within(row).getByRole('button', { name: `Más acciones para ${name}` }))
}

function menuAction(row, productName, action) {
  openMenu(row, productName)
  fireEvent.click(within(row).getByRole('menuitem', { name: action }))
}

describe('ProductsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listarProductos).mockResolvedValue(products)
    vi.mocked(crearProducto).mockResolvedValue({})
    vi.mocked(editarProducto).mockResolvedValue({})
    vi.mocked(registrarEntrada).mockResolvedValue({})
    vi.mocked(ajustarInventario).mockResolvedValue({})
    vi.mocked(darBajaProducto).mockResolvedValue({})
    vi.mocked(listarMovimientosProducto).mockResolvedValue([])
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('crea productos con stock inicial opcional y envía saldo cero si se omite', async () => {
    render(<ProductsPage negocioId={7} />)
    await screen.findByText('Café')

    expect(screen.getByLabelText(/Stock inicial/)).toBeInTheDocument()
    expect(screen.getByText(/primera entrada de Movimientos/)).toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Chocolate' } })
    fireEvent.change(screen.getByLabelText('Precio unitario'), { target: { value: '45.50' } })
    fireEvent.change(screen.getByLabelText(/Stock inicial/), { target: { value: '12' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar producto' }))

    await waitFor(() => expect(crearProducto).toHaveBeenCalledWith(7, {
      nombre: 'Chocolate',
      precio_unitario: 45.5,
      stock_actual: 12,
    }))
  })

  it('envía stock cero cuando el campo opcional queda vacío', async () => {
    render(<ProductsPage negocioId={7} />)
    await screen.findByText('Café')

    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Galletas' } })
    fireEvent.change(screen.getByLabelText('Precio unitario'), { target: { value: '18' } })
    fireEvent.click(screen.getByRole('button', { name: 'Registrar producto' }))

    await waitFor(() => expect(crearProducto).toHaveBeenCalledWith(7, {
      nombre: 'Galletas',
      precio_unitario: 18,
      stock_actual: 0,
    }))
  })

  it('registra una entrada para un producto activo', async () => {
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue('11111111-1111-4111-8111-111111111111')
    render(<ProductsPage negocioId={7} />)
    await screen.findByText('Café')

    menuAction(productRow('Café'), 'Café', 'Registrar entrada')
    const form = operationForm('Registrar entrada')
    fireEvent.change(within(form).getByLabelText('Cantidad'), { target: { value: '4' } })
    fireEvent.change(within(form).getByLabelText('Motivo'), { target: { value: 'Compra a proveedor' } })
    fireEvent.submit(form)

    await waitFor(() => expect(registrarEntrada).toHaveBeenCalledWith(
      1, 4, 'Compra a proveedor', '11111111-1111-4111-8111-111111111111',
    ))
    expect(await screen.findByRole('status')).toHaveTextContent('Entrada de 4 unidades registrada para Café.')
  })

  it('no ofrece registrar entrada para productos inactivos', async () => {
    render(<ProductsPage negocioId={7} />)
    await screen.findByText('Té fuera de catálogo')

    const row = productRow('Té fuera de catálogo')
    expect(within(row).getByText('Inactivo')).toBeInTheDocument()
    openMenu(row, 'Té fuera de catálogo')
    expect(within(row).queryByRole('menuitem', { name: 'Registrar entrada' })).not.toBeInTheDocument()
    expect(within(row).getByRole('menuitem', { name: 'Ajustar saldo' })).toBeInTheDocument()
  })

  it('permite ajustar el saldo de un producto inactivo', async () => {
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue('22222222-2222-4222-8222-222222222222')
    render(<ProductsPage negocioId={7} />)
    await screen.findByText('Té fuera de catálogo')

    menuAction(productRow('Té fuera de catálogo'), 'Té fuera de catálogo', 'Ajustar saldo')
    const form = operationForm('Ajustar saldo')
    fireEvent.change(within(form).getByLabelText('Saldo objetivo'), { target: { value: '10' } })
    fireEvent.change(within(form).getByLabelText('Motivo'), { target: { value: 'Conteo físico' } })
    fireEvent.submit(form)

    await waitFor(() => expect(ajustarInventario).toHaveBeenCalledWith(
      2, 10, 'Conteo físico', '22222222-2222-4222-8222-222222222222',
    ))
  })

  it('pide confirmación antes de un ajuste descendente', async () => {
    const confirm = vi.spyOn(window, 'confirm')
      .mockReturnValueOnce(false)
      .mockReturnValueOnce(true)
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue('55555555-5555-4555-8555-555555555555')
    render(<ProductsPage negocioId={7} />)
    await screen.findByText('Café')

    menuAction(productRow('Café'), 'Café', 'Ajustar saldo')
    const form = operationForm('Ajustar saldo')
    fireEvent.change(within(form).getByLabelText('Saldo objetivo'), { target: { value: '3' } })
    fireEvent.change(within(form).getByLabelText('Motivo'), { target: { value: 'Conteo físico' } })
    fireEvent.submit(form)

    expect(confirm).toHaveBeenCalledWith('El saldo de Café bajará de 5 a 3. ¿Confirmar ajuste?')
    expect(ajustarInventario).not.toHaveBeenCalled()

    fireEvent.submit(form)
    await waitFor(() => expect(ajustarInventario).toHaveBeenCalledWith(
      1, 3, 'Conteo físico', '55555555-5555-4555-8555-555555555555',
    ))
  })

  it('requiere un motivo y anuncia el error', async () => {
    render(<ProductsPage negocioId={7} />)
    await screen.findByText('Café')

    menuAction(productRow('Café'), 'Café', 'Registrar entrada')
    const form = operationForm('Registrar entrada')
    fireEvent.change(within(form).getByLabelText('Cantidad'), { target: { value: '2' } })
    fireEvent.submit(form)

    expect(await screen.findByRole('alert')).toHaveTextContent('El motivo es obligatorio.')
    expect(registrarEntrada).not.toHaveBeenCalled()
  })

  it('conserva la UUID al reintentar un error y genera otra después del éxito', async () => {
    const randomUUID = vi.spyOn(globalThis.crypto, 'randomUUID')
      .mockReturnValueOnce('33333333-3333-4333-8333-333333333333')
      .mockReturnValueOnce('44444444-4444-4444-8444-444444444444')
    vi.mocked(registrarEntrada)
      .mockRejectedValueOnce(new Error('Fallo temporal'))
      .mockResolvedValue({})

    render(<ProductsPage negocioId={7} />)
    await screen.findByText('Café')
    menuAction(productRow('Café'), 'Café', 'Registrar entrada')
    let form = operationForm('Registrar entrada')
    fireEvent.change(within(form).getByLabelText('Cantidad'), { target: { value: '2' } })
    fireEvent.change(within(form).getByLabelText('Motivo'), { target: { value: 'Recepción' } })
    fireEvent.submit(form)
    expect(await screen.findByRole('alert')).toHaveTextContent('Fallo temporal')

    fireEvent.submit(form)
    await waitFor(() => expect(registrarEntrada).toHaveBeenCalledTimes(2))
    expect(registrarEntrada.mock.calls[0][3]).toBe('33333333-3333-4333-8333-333333333333')
    expect(registrarEntrada.mock.calls[1][3]).toBe('33333333-3333-4333-8333-333333333333')
    expect(await screen.findByRole('status')).toHaveTextContent('Entrada de 2 unidades registrada')

    menuAction(productRow('Café'), 'Café', 'Registrar entrada')
    form = operationForm('Registrar entrada')
    fireEvent.change(within(form).getByLabelText('Cantidad'), { target: { value: '1' } })
    fireEvent.change(within(form).getByLabelText('Motivo'), { target: { value: 'Otra recepción' } })
    fireEvent.submit(form)
    await waitFor(() => expect(registrarEntrada).toHaveBeenCalledTimes(3))

    expect(registrarEntrada.mock.calls[2][3]).toBe('44444444-4444-4444-8444-444444444444')
    expect(randomUUID).toHaveBeenCalledTimes(2)
  })

  it('muestra estado y saldo accesibles para cada producto', async () => {
    render(<ProductsPage negocioId={7} />)
    await screen.findByText('Café')

    expect(within(productRow('Café')).getByText('Activo')).toBeInTheDocument()
    expect(within(productRow('Café')).getByText('5 unidades')).toBeInTheDocument()
    expect(within(productRow('Té fuera de catálogo')).getByText('8 unidades')).toBeInTheDocument()
  })

  it('limpia operaciones y edición al cambiar de negocio', async () => {
    const nextProducts = [{
      producto_id: 9,
      nombre: 'Producto del negocio 8',
      precio_unitario: 35,
      stock_actual: 2,
      activo: true,
    }]
    vi.mocked(listarProductos)
      .mockResolvedValueOnce(products)
      .mockResolvedValueOnce(nextProducts)

    const { rerender } = render(<ProductsPage negocioId={7} />)
    await screen.findByText('Café')
    menuAction(productRow('Café'), 'Café', 'Editar')
    menuAction(productRow('Café'), 'Café', 'Registrar entrada')
    fireEvent.change(screen.getByLabelText('Cantidad'), { target: { value: '4' } })
    fireEvent.change(screen.getByLabelText('Motivo'), { target: { value: 'Recepción pendiente' } })

    rerender(<ProductsPage negocioId={8} />)

    expect(screen.queryByRole('heading', { name: 'Registrar entrada' })).not.toBeInTheDocument()
    expect(await screen.findByText('Producto del negocio 8')).toBeInTheDocument()
    expect(screen.queryByText('Café')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Registrar producto' })).toBeInTheDocument()
    expect(screen.getByLabelText('Nombre')).toHaveValue('')
    expect(registrarEntrada).not.toHaveBeenCalled()
    expect(listarProductos).toHaveBeenLastCalledWith(8)
  })

  it('mueve el foco al formulario y lo devuelve al botón al cancelar', async () => {
    render(<ProductsPage negocioId={7} />)
    await screen.findByText('Café')
    const trigger = within(productRow('Café')).getByRole('button', { name: 'Más acciones para Café' })

    menuAction(productRow('Café'), 'Café', 'Registrar entrada')

    expect(screen.getByLabelText('Cantidad')).toHaveFocus()
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(trigger).toHaveFocus())
  })

  it('cierra el menú contextual con Escape y con clic fuera', async () => {
    render(<ProductsPage negocioId={7} />)
    await screen.findByText('Café')
    const row = productRow('Café')

    openMenu(row, 'Café')
    expect(within(row).getByRole('menuitem', { name: 'Movimientos' })).toBeInTheDocument()
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(within(row).queryByRole('menuitem', { name: 'Movimientos' })).not.toBeInTheDocument()

    openMenu(row, 'Café')
    fireEvent.click(document.body)
    expect(within(row).queryByRole('menuitem', { name: 'Movimientos' })).not.toBeInTheDocument()
  })

  it('muestra el error de baja dentro del modal activo', async () => {
    vi.mocked(darBajaProducto).mockRejectedValueOnce(new Error('No se pudo dar de baja'))
    vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue('66666666-6666-4666-8666-666666666666')
    render(<ProductsPage negocioId={7} />)
    await screen.findByText('Café')

    menuAction(productRow('Café'), 'Café', 'Dar de baja')
    const dialog = screen.getByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Motivo de baja'), { target: { value: 'Descontinuado' } })
    fireEvent.submit(dialog.querySelector('form'))

    await waitFor(() => expect(within(dialog).getByRole('alert')).toHaveTextContent('No se pudo dar de baja'))
    expect(screen.getAllByRole('alert')).toHaveLength(1)
  })
})
