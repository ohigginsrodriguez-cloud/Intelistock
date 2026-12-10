import { useState } from 'react'
import { useNavigate } from 'react-router'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { Download, PackageOpen, Plus } from 'lucide-react'
import { businessKeys } from '@/shared/api/keys'
import { useBusiness } from '@/shared/context/business'
import { Button } from '@/shared/components/ui/Button'
import { Badge, PageHeader, Pagination, SearchInput } from '@/shared/components/ui/Display'
import { Field } from '@/shared/components/forms/Field'
import { EmptyState, ErrorState, SkeletonRows } from '@/shared/components/feedback/States'
import { errorMessage } from '@/shared/lib/errors'
import { useToast } from '@/shared/context/toast'
import { formatQuantity, todayISO } from '@/shared/lib/format'
import { formatMoney } from '@/shared/lib/money'
import { downloadCsv } from '@/shared/lib/csv'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { useUrlState } from '@/shared/hooks/useUrlState'
import { listProducts, type ProductFilters } from '../api'
import { InventoryNav } from '../components/InventoryNav'
import { ProductActions } from '../components/ProductActions'
import { ProductFormDialog } from '../components/ProductDialogs'

const PAGE_SIZE = 25
const DEFAULTS = { q: '', activo: 'true', existencias: '', orden: 'nombre' }

export default function ProductsPage() {
  useDocumentTitle('Inventario')
  const { businessId, basePath, isAdmin } = useBusiness()
  const navigate = useNavigate()
  const toast = useToast()
  const { values, offset, set } = useUrlState(DEFAULTS)
  const [creating, setCreating] = useState(false)
  const [exporting, setExporting] = useState(false)
  const filters = values as ProductFilters

  const products = useQuery({
    queryKey: [...businessKeys.products(businessId), 'lista', filters, offset],
    queryFn: ({ signal }) => listProducts(businessId, filters, offset, PAGE_SIZE, signal),
    placeholderData: keepPreviousData,
  })

  const exportAll = async () => {
    setExporting(true)
    try {
      const all = await listProducts(businessId, filters, 0, 200)
      let items = all.items
      // El listado admite 200 por página; se reúnen todas las páginas.
      for (let next = 200; next < all.total; next += 200) {
        items = items.concat((await listProducts(businessId, filters, next, 200)).items)
      }
      downloadCsv(`inventario_${todayISO()}.csv`, ['Producto', 'SKU', 'Existencias', 'Precio de venta (MXN)', 'Estado'],
        items.map((product) => [product.nombre, product.sku ?? '', product.stock_actual, product.precio_unitario, product.activo ? 'Activo' : 'Dado de baja']))
    } catch (error) {
      toast.error('No se pudo exportar', errorMessage(error))
    } finally {
      setExporting(false)
    }
  }

  const filtered = values.q !== '' || values.existencias !== '' || values.activo !== 'true'

  return (
    <div className="page">
      <PageHeader
        title="Inventario"
        description="Productos, existencias y precios de venta del negocio."
        actions={isAdmin && <Button variant="primary" icon={<Plus aria-hidden="true" />} onClick={() => setCreating(true)}>Nuevo producto</Button>}
      />
      <InventoryNav />

      <section className="card" aria-label="Catálogo de productos">
        <div className="filter-bar" role="search">
          <div className="field field-search">
            <label className="field-label" htmlFor="buscar-producto">Buscar</label>
            <SearchInput id="buscar-producto" label="Buscar por nombre o SKU" placeholder="Nombre o SKU" value={values.q} onChange={(q) => set({ q })} />
          </div>
          <Field label="Estado">
            {(control) => (
              <select {...control} className="select" value={values.activo} onChange={(event) => set({ activo: event.target.value })}>
                <option value="true">Activos</option>
                <option value="false">Dados de baja</option>
                <option value="">Todos</option>
              </select>
            )}
          </Field>
          <Field label="Existencias">
            {(control) => (
              <select {...control} className="select" value={values.existencias} onChange={(event) => set({ existencias: event.target.value })}>
                <option value="">Todas</option>
                <option value="sin_stock">Sin existencias</option>
                <option value="con_stock">Con existencias</option>
              </select>
            )}
          </Field>
          <Field label="Ordenar por">
            {(control) => (
              <select {...control} className="select" value={values.orden} onChange={(event) => set({ orden: event.target.value })}>
                <option value="nombre">Nombre (A–Z)</option>
                <option value="existencias">Menos existencias</option>
                <option value="existencias_desc">Más existencias</option>
                <option value="precio_desc">Precio más alto</option>
                <option value="precio">Precio más bajo</option>
                <option value="recientes">Más recientes</option>
              </select>
            )}
          </Field>
          <div className="row" style={{ marginLeft: 'auto' }}>
            <Button icon={<Download aria-hidden="true" />} loading={exporting} disabled={!products.data?.total} onClick={exportAll}>Exportar CSV</Button>
          </div>
        </div>

        {products.isError ? <ErrorState error={products.error} onRetry={() => void products.refetch()} />
          : products.data?.total === 0 ? (
            filtered
              ? <EmptyState title="Ningún producto coincide">Cambia la búsqueda o los filtros.</EmptyState>
              : <EmptyState title="Aún no hay productos" icon={<PackageOpen aria-hidden="true" />}
                action={isAdmin ? <Button variant="primary" onClick={() => setCreating(true)}>Registrar el primer producto</Button> : undefined}>
                {isAdmin ? 'Registra los productos que vendes para empezar a capturar ventas.' : 'Un administrador debe registrar los productos.'}
              </EmptyState>
          ) : (
            <div className="table-wrap" aria-busy={products.isFetching}>
              <table className="table">
                <caption className="sr-only">Productos del catálogo</caption>
                <thead>
                  <tr>
                    <th scope="col">Producto</th>
                    <th scope="col" className="num">Existencias</th>
                    <th scope="col" className="num">Precio de venta</th>
                    <th scope="col" className="hide-sm">Estado</th>
                    {isAdmin && <th scope="col" className="actions"><span className="sr-only">Acciones</span></th>}
                  </tr>
                </thead>
                {products.isPending ? <SkeletonRows columns={isAdmin ? 5 : 4} /> : (
                  <tbody>
                    {products.data?.items.map((product) => {
                      const href = `${basePath}/inventario/productos/${product.producto_id}`
                      return (
                        <tr key={product.producto_id} className="is-clickable" onClick={() => navigate(href)}>
                          <td>
                            <a className="cell-title" href={href} onClick={(event) => { event.preventDefault(); navigate(href) }}>{product.nombre}</a>
                            {product.sku && <span className="cell-sub mono">SKU {product.sku}</span>}
                          </td>
                          <td className="num">
                            {product.stock_actual === 0 ? <Badge tone="warning">Sin existencias</Badge> : formatQuantity(product.stock_actual)}
                          </td>
                          <td className="num">{formatMoney(product.precio_unitario)}</td>
                          <td className="hide-sm">{product.activo ? <Badge tone="success">Activo</Badge> : <Badge>Dado de baja</Badge>}</td>
                          {isAdmin && <td className="actions"><ProductActions product={product} /></td>}
                        </tr>
                      )
                    })}
                  </tbody>
                )}
              </table>
            </div>
          )}
        {products.data && (
          <Pagination offset={offset} limit={PAGE_SIZE} total={products.data.total} busy={products.isFetching}
            label="Páginas del catálogo" onChange={(next) => set({ offset: next })} />
        )}
      </section>
      {creating && (
        <ProductFormDialog open onClose={() => setCreating(false)}
          onSaved={(product) => navigate(`${basePath}/inventario/productos/${product.producto_id}`)} />
      )}
    </div>
  )
}
