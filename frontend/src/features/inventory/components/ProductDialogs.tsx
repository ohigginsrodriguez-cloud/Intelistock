import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ApiError, newIdempotencyKey } from '@/shared/api/client'
import { businessKeys } from '@/shared/api/keys'
import type { Product } from '@/shared/api/types'
import { useBusiness } from '@/shared/context/business'
import { Button } from '@/shared/components/ui/Button'
import { Dialog } from '@/shared/components/ui/Dialog'
import { Field } from '@/shared/components/forms/Field'
import { Alert } from '@/shared/components/feedback/States'
import { useToast } from '@/shared/context/toast'
import { centsToDecimal, toCents } from '@/shared/lib/money'
import { formatQuantity } from '@/shared/lib/format'
import { adjustStock, createProduct, deactivateProduct, registerEntry, updateProduct } from '../api'

function useInvalidateInventory() {
  const { businessId } = useBusiness()
  const queryClient = useQueryClient()
  return () => {
    void queryClient.invalidateQueries({ queryKey: businessKeys.products(businessId) })
    void queryClient.invalidateQueries({ queryKey: businessKeys.movements(businessId) })
    void queryClient.invalidateQueries({ queryKey: businessKeys.dashboard(businessId) })
  }
}

const SKU = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,63}$/

/** Alta y edición. Las existencias no se editan aquí: se ajustan con movimientos. */
export function ProductFormDialog({ product, open, onClose, onSaved }: {
  product?: Product | null
  open: boolean
  onClose: () => void
  onSaved?: (product: Product) => void
}) {
  const { businessId } = useBusiness()
  const toast = useToast()
  const invalidate = useInvalidateInventory()
  const editing = Boolean(product)
  const [form, setForm] = useState({
    nombre: product?.nombre ?? '', sku: product?.sku ?? '', precio: product?.precio_unitario ?? '', stock: '',
  })
  const [touched, setTouched] = useState(false)

  const price = toCents(form.precio)
  const stock = form.stock.trim() === '' ? 0 : /^\d+$/.test(form.stock.trim()) ? Number(form.stock) : null
  const errors = {
    nombre: !form.nombre.trim() ? 'Escribe el nombre del producto.' : null,
    sku: form.sku.trim() && !SKU.test(form.sku.trim()) ? 'Usa letras, números, punto, guion, guion bajo o diagonal.' : null,
    precio: price === null || price < 0 ? 'Escribe un precio válido, por ejemplo 25.50.' : null,
    stock: !editing && stock === null ? 'Escribe una cantidad entera.' : null,
  }

  const mutation = useMutation({
    mutationFn: () => {
      const input = {
        nombre: form.nombre.trim(),
        sku: form.sku.trim() ? form.sku.trim().toUpperCase() : null,
        precio_unitario: centsToDecimal(price ?? 0),
      }
      return product ? updateProduct(product.producto_id, input) : createProduct(businessId, { ...input, stock_actual: stock ?? 0 })
    },
    onSuccess: (saved) => {
      invalidate()
      toast.success(editing ? 'Producto actualizado' : 'Producto registrado', saved.nombre)
      onSaved?.(saved)
      onClose()
    },
  })
  const serverError = mutation.error instanceof ApiError ? mutation.error : null
  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [key]: event.target.value }))

  return (
    <Dialog
      open={open}
      title={editing ? 'Editar producto' : 'Nuevo producto'}
      description={editing ? 'Las existencias se cambian con entradas o ajustes, no desde aquí.' : 'Podrás registrar más existencias después con una entrada.'}
      onClose={onClose}
      busy={mutation.isPending}
      footer={(
        <>
          <Button onClick={onClose} disabled={mutation.isPending}>Cancelar</Button>
          <Button variant="primary" loading={mutation.isPending} onClick={() => {
            setTouched(true)
            if (!Object.values(errors).some(Boolean)) mutation.mutate()
          }}>
            {editing ? 'Guardar cambios' : 'Registrar producto'}
          </Button>
        </>
      )}
    >
      <Field label="Nombre" required error={touched ? errors.nombre : serverError?.fieldErrors.nombre ?? null}>
        {(control) => <input {...control} className="input" maxLength={150} autoComplete="off" value={form.nombre} onChange={set('nombre')} />}
      </Field>
      <div className="form-grid">
        <Field label="SKU" optional hint="Código propio del producto. Debe ser único en el negocio."
          error={touched ? errors.sku : null}>
          {(control) => <input {...control} className="input mono" maxLength={64} autoComplete="off" value={form.sku} onChange={set('sku')} />}
        </Field>
        <Field label="Precio de venta (MXN)" required error={touched ? errors.precio : null}>
          {(control) => <input {...control} className="input tabular" inputMode="decimal" value={form.precio} onChange={set('precio')} placeholder="0.00" />}
        </Field>
      </div>
      {!editing && (
        <Field label="Existencias iniciales" optional hint="Se registran como la primera entrada de inventario." error={touched ? errors.stock : null}>
          {(control) => <input {...control} className="input tabular" inputMode="numeric" value={form.stock} onChange={set('stock')} placeholder="0" style={{ maxWidth: 160 }} />}
        </Field>
      )}
      {serverError && <Alert tone="danger" live="assertive">{serverError.message}</Alert>}
    </Dialog>
  )
}

/** Entrada (suma existencias) o ajuste a un saldo contado; ambos exigen motivo. */
export function StockDialog({ product, mode, open, onClose }: {
  product: Product
  mode: 'entrada' | 'ajuste'
  open: boolean
  onClose: () => void
}) {
  const toast = useToast()
  const invalidate = useInvalidateInventory()
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const [confirmDecrease, setConfirmDecrease] = useState(false)
  const keyRef = useRef(newIdempotencyKey())

  const value = /^\d+$/.test(amount.trim()) ? Number(amount) : null
  const errors = {
    amount: value === null ? 'Escribe un número entero.'
      : mode === 'entrada' && value < 1 ? 'La entrada debe ser de al menos 1 unidad.'
        : mode === 'ajuste' && value === product.stock_actual ? 'Es igual a las existencias actuales.' : null,
    reason: !reason.trim() ? 'Escribe el motivo.' : null,
  }
  const decreasing = mode === 'ajuste' && value !== null && value < product.stock_actual

  const mutation = useMutation({
    mutationFn: () => mode === 'entrada'
      ? registerEntry(product.producto_id, value ?? 0, reason.trim(), keyRef.current)
      : adjustStock(product.producto_id, value ?? 0, reason.trim(), keyRef.current),
    onSuccess: () => {
      invalidate()
      toast.success(mode === 'entrada' ? `Entrada registrada: +${formatQuantity(value)}` : `Existencias ajustadas a ${formatQuantity(value)}`, product.nombre)
      onClose()
    },
    onError: (error) => {
      if (!(error instanceof ApiError) || !error.resultadoIncierto) keyRef.current = newIdempotencyKey()
    },
  })

  const submit = () => {
    setTouched(true)
    if (Object.values(errors).some(Boolean)) return
    if (decreasing && !confirmDecrease) { setConfirmDecrease(true); return }
    mutation.mutate()
  }

  return (
    <Dialog
      open={open}
      title={mode === 'entrada' ? `Registrar entrada · ${product.nombre}` : `Ajustar existencias · ${product.nombre}`}
      description={`Existencias actuales: ${formatQuantity(product.stock_actual)}.`}
      onClose={onClose}
      busy={mutation.isPending}
      footer={(
        <>
          <Button onClick={onClose} disabled={mutation.isPending}>Cancelar</Button>
          <Button variant={decreasing && confirmDecrease ? 'danger' : 'primary'} loading={mutation.isPending} onClick={submit}>
            {mode === 'entrada' ? 'Registrar entrada' : decreasing && confirmDecrease ? 'Confirmar reducción' : 'Guardar ajuste'}
          </Button>
        </>
      )}
    >
      <Field
        label={mode === 'entrada' ? 'Unidades que entran' : 'Existencias contadas'}
        required
        hint={mode === 'ajuste' ? 'Escribe cuántas unidades hay físicamente; se registra la diferencia.' : undefined}
        error={touched ? errors.amount : null}
      >
        {(control) => <input {...control} className="input tabular" inputMode="numeric" style={{ maxWidth: 160 }}
          value={amount} onChange={(event) => { setAmount(event.target.value); setConfirmDecrease(false); keyRef.current = newIdempotencyKey() }} />}
      </Field>
      <Field label="Motivo" required hint={mode === 'entrada' ? 'Por ejemplo: compra a proveedor, factura 1234.' : 'Por ejemplo: conteo físico, merma, producto dañado.'}
        error={touched ? errors.reason : null}>
        {(control) => <textarea {...control} className="textarea" maxLength={500} value={reason}
          onChange={(event) => { setReason(event.target.value); keyRef.current = newIdempotencyKey() }} />}
      </Field>
      {decreasing && confirmDecrease && (
        <Alert tone="warning" live="polite" title="Vas a reducir existencias">
          Pasarán de {formatQuantity(product.stock_actual)} a {formatQuantity(value)} ({formatQuantity((value ?? 0) - product.stock_actual)}). Confirma si es correcto.
        </Alert>
      )}
      {mutation.error instanceof ApiError && <Alert tone="danger" live="assertive">{mutation.error.message}</Alert>}
    </Dialog>
  )
}

/** Baja lógica: el producto conserva su historial y deja de venderse. */
export function DeactivateDialog({ product, open, onClose }: { product: Product; open: boolean; onClose: () => void }) {
  const toast = useToast()
  const invalidate = useInvalidateInventory()
  const [reason, setReason] = useState('')
  const [touched, setTouched] = useState(false)
  const keyRef = useRef(newIdempotencyKey())
  const mutation = useMutation({
    mutationFn: () => deactivateProduct(product.producto_id, reason.trim(), keyRef.current),
    onSuccess: () => {
      invalidate()
      toast.success('Producto dado de baja', product.nombre)
      onClose()
    },
  })
  return (
    <Dialog
      open={open}
      role="alertdialog"
      title={`Dar de baja · ${product.nombre}`}
      description="Ya no podrá venderse ni recibir entradas. Su historial de ventas y movimientos se conserva. No se puede reactivar desde la aplicación."
      onClose={onClose}
      busy={mutation.isPending}
      footer={(
        <>
          <Button onClick={onClose} disabled={mutation.isPending}>Cancelar</Button>
          <Button variant="danger" loading={mutation.isPending} onClick={() => { setTouched(true); if (reason.trim()) mutation.mutate() }}>
            Dar de baja
          </Button>
        </>
      )}
    >
      <Field label="Motivo" required error={touched && !reason.trim() ? 'Escribe el motivo.' : null}>
        {(control) => <textarea {...control} className="textarea" maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} />}
      </Field>
      {mutation.error instanceof ApiError && <Alert tone="danger" live="assertive">{mutation.error.message}</Alert>}
    </Dialog>
  )
}
