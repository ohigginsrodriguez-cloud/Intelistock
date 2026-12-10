import { useState } from 'react'
import { Ban, MoreHorizontal, PackagePlus, Pencil, Scale } from 'lucide-react'
import type { Product } from '@/shared/api/types'
import { IconButton } from '@/shared/components/ui/Button'
import { Menu, type MenuItem } from '@/shared/components/ui/Menu'
import { DeactivateDialog, ProductFormDialog, StockDialog } from './ProductDialogs'

type Action = 'editar' | 'entrada' | 'ajuste' | 'baja' | null

/** Acciones administrativas de un producto (solo se muestran a administradores). */
export function ProductActions({ product }: { product: Product }) {
  const [action, setAction] = useState<Action>(null)
  const items: MenuItem[] = [
    { key: 'editar', label: 'Editar datos', icon: <Pencil aria-hidden="true" />, onSelect: () => setAction('editar') },
    { key: 'entrada', label: 'Registrar entrada', icon: <PackagePlus aria-hidden="true" />, disabled: !product.activo, onSelect: () => setAction('entrada') },
    { key: 'ajuste', label: 'Ajustar existencias', icon: <Scale aria-hidden="true" />, onSelect: () => setAction('ajuste') },
  ]
  if (product.activo) {
    items.push({ key: 'baja', label: 'Dar de baja', icon: <Ban aria-hidden="true" />, danger: true, separatorBefore: true, onSelect: () => setAction('baja') })
  }
  const close = () => setAction(null)
  // Detiene la propagación: los diálogos (portales) también burbujean por el árbol de React.
  return (
    <span onClick={(event) => event.stopPropagation()}>
      <span>
        <Menu
          label={`Acciones de ${product.nombre}`}
          items={items}
          trigger={({ ref, ...props }) => (
            <IconButton ref={ref} small label={`Acciones de ${product.nombre}`} {...props}>
              <MoreHorizontal aria-hidden="true" />
            </IconButton>
          )}
        />
      </span>
      {action === 'editar' && <ProductFormDialog product={product} open onClose={close} />}
      {(action === 'entrada' || action === 'ajuste') && <StockDialog product={product} mode={action} open onClose={close} />}
      {action === 'baja' && <DeactivateDialog product={product} open onClose={close} />}
    </span>
  )
}
