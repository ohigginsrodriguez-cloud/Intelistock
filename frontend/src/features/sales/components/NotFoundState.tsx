import { SearchX } from 'lucide-react'
import { useBusiness } from '@/shared/context/business'
import { ButtonLink } from '@/shared/components/ui/Button'
import { EmptyState } from '@/shared/components/feedback/States'

export function NotFoundState() {
  const { basePath } = useBusiness()
  return (
    <div className="page page-narrow">
      <div className="card">
        <EmptyState title="No encontramos esta venta" icon={<SearchX aria-hidden="true" />}
          action={<ButtonLink to={`${basePath}/ventas`} variant="primary">Ir al historial</ButtonLink>}>
          Puede que el folio sea incorrecto o que pertenezca a otro negocio.
        </EmptyState>
      </div>
    </div>
  )
}
