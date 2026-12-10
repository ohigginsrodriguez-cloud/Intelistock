import { Link, useParams } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { ApiError } from '@/shared/api/client'
import { businessKeys } from '@/shared/api/keys'
import { useBusiness } from '@/shared/context/business'
import { ButtonLink } from '@/shared/components/ui/Button'
import { PageHeader } from '@/shared/components/ui/Display'
import { Alert, EmptyState, ErrorState, LoadingState } from '@/shared/components/feedback/States'
import { formatDate, formatDateTime, formatQuantity } from '@/shared/lib/format'
import { formatMoney } from '@/shared/lib/money'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { getImport } from '../api'

export default function ImportDetailPage() {
  const params = useParams()
  const importId = Number(params.importId)
  const { businessId, basePath } = useBusiness()
  useDocumentTitle(`Importación #${importId}`)
  const detail = useQuery({
    queryKey: [...businessKeys.imports(businessId), 'detalle', importId],
    queryFn: ({ signal }) => getImport(businessId, importId, signal),
    enabled: Number.isInteger(importId),
  })
  if (detail.isPending) return <div className="page"><LoadingState /></div>
  if (detail.isError) {
    if (detail.error instanceof ApiError && detail.error.kind === 'not_found') {
      return <div className="page page-narrow"><div className="card"><EmptyState title="No encontramos esta importación"
        action={<ButtonLink to={`${basePath}/importaciones`}>Ir al historial</ButtonLink>} /></div></div>
    }
    return <div className="page"><ErrorState error={detail.error} onRetry={() => void detail.refetch()} /></div>
  }
  const data = detail.data
  return (
    <div className="page page-narrow">
      <PageHeader title={data.nombre_archivo ?? `Importación #${data.importacion_id}`}
        description={data.importada_en ? `Importada el ${formatDateTime(data.importada_en)}${data.importada_por_nombre ? ` por ${data.importada_por_nombre}` : ''}.` : undefined} />
      <div className="metric-grid">
        <div className="metric"><div className="metric-label">Filas aceptadas</div><div className="metric-value">{formatQuantity(data.filas_insertadas)}</div></div>
        <div className="metric"><div className="metric-label">Filas omitidas</div><div className="metric-value">{formatQuantity(data.filas_omitidas)}</div>
          <div className="metric-hint">Productos que no estaban en el catálogo</div></div>
        <div className="metric"><div className="metric-label">Total importado</div><div className="metric-value">{formatMoney(data.total_importado)}</div></div>
      </div>
      <section className="card"><div className="card-body">
        <dl className="description-list">
          <div><dt>Periodo</dt><dd>{data.fecha_desde ? `${formatDate(data.fecha_desde)} – ${formatDate(data.fecha_hasta)}` : 'Sin dato'}</dd></div>
          <div><dt>Días registrados</dt><dd>{formatQuantity(data.ventas_vinculadas)}</dd></div>
          <div><dt>Filas procesadas</dt><dd>{formatQuantity(data.filas_procesadas)}</dd></div>
        </dl>
      </div></section>
      {data.ventas_vinculadas === 0 && (
        <Alert tone="neutral">Esta importación es anterior al registro detallado: sus ventas existen, pero no quedaron vinculadas a este registro.</Alert>
      )}
      <Alert tone="info">
        Cada día importado se guarda como un total diario, no como tickets individuales. Puedes verlos en{' '}
        <Link to={`${basePath}/ventas?origen=importacion`}>Ventas → Importaciones</Link>.
      </Alert>
    </div>
  )
}
