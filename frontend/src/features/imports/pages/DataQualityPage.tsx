import { useState } from 'react'
import { Link } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2 } from 'lucide-react'
import { ApiError } from '@/shared/api/client'
import { businessKeys } from '@/shared/api/keys'
import type { DataQuality, DayClass } from '@/shared/api/types'
import { useBusiness } from '@/shared/context/business'
import { Button } from '@/shared/components/ui/Button'
import { ConfirmDialog } from '@/shared/components/ui/ConfirmDialog'
import { PageHeader } from '@/shared/components/ui/Display'
import { Field } from '@/shared/components/forms/Field'
import { Alert, ErrorState, LoadingState } from '@/shared/components/feedback/States'
import { useToast } from '@/shared/context/toast'
import { addDays, formatDate, formatDateTime, formatQuantity, isoWeekday, plural, todayISO } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { confirmCoverage, fetchDataQuality, listCoverage } from '../api'
import { ImportsNav } from '../components/ImportsNav'

const MINIMUM_DAYS = 30

const DAY_CLASSES: Record<DayClass, { label: string; help: string; color: string; pattern?: string }> = {
  con_ventas: { label: 'Con ventas', help: 'Hay ventas registradas ese día.', color: 'var(--color-primary)' },
  cero_confirmado: { label: 'Sin ventas (confirmado)', help: 'Abierto y confirmaste que no hubo ventas.', color: 'var(--color-success-background)' },
  sin_confirmar: { label: 'Sin ventas por confirmar', help: 'Abierto, sin ventas registradas y sin confirmar: podría faltar información.', color: 'var(--color-warning-background)', pattern: 'repeating-linear-gradient(45deg, var(--color-warning) 0 1px, transparent 1px 5px)' },
  cerrado: { label: 'Cerrado', help: 'El calendario indica que el negocio no abrió.', color: 'var(--color-surface-sunken)' },
  sin_dato: { label: 'Sin información', help: 'Marcado explícitamente sin información.', color: 'var(--color-surface-muted)' },
  sin_configurar: { label: 'Horario sin configurar', help: 'No hay horario ni excepción para ese día.', color: 'transparent', pattern: 'repeating-linear-gradient(-45deg, var(--color-border-strong) 0 1px, transparent 1px 6px)' },
}

function DayGrid({ data }: { data: DataQuality }) {
  const leading = isoWeekday(data.desde) - 1
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: 3, maxWidth: 380 }}
        role="list" aria-label="Días del periodo y su situación">
        {['L', 'M', 'M', 'J', 'V', 'S', 'D'].map((day, index) => (
          <span key={`${day}-${index}`} aria-hidden="true" className="text-xs text-muted" style={{ textAlign: 'center' }}>{day}</span>
        ))}
        {Array.from({ length: leading }, (_, index) => <span key={`vacio-${index}`} aria-hidden="true" />)}
        {data.dias.map((day) => {
          const meta = DAY_CLASSES[day.clase]
          return (
            <span key={day.fecha} role="listitem" title={`${formatDate(day.fecha)}: ${meta.label}`}
              aria-label={`${formatDate(day.fecha, 'long')}: ${meta.label}${day.unidades_vendidas ? `, ${day.unidades_vendidas} unidades` : ''}`}
              style={{ aspectRatio: '1', borderRadius: 3, border: '1px solid var(--color-border)', background: meta.pattern ?? meta.color, backgroundColor: meta.color, display: 'grid', placeItems: 'center', fontSize: 11, color: day.clase === 'con_ventas' ? 'var(--color-primary-foreground)' : 'var(--color-text-secondary)' }}>
              {Number(day.fecha.slice(8))}
            </span>
          )
        })}
      </div>
    </div>
  )
}

export default function DataQualityPage() {
  useDocumentTitle('Calidad de datos')
  const { businessId, basePath } = useBusiness()
  const queryClient = useQueryClient()
  const toast = useToast()
  const yesterday = addDays(todayISO(), -1)
  const [range, setRange] = useState({ desde: addDays(yesterday, -89), hasta: yesterday })
  const [coverage, setCoverage] = useState({ desde: '', hasta: '' })
  const [confirming, setConfirming] = useState(false)
  const invalid = range.desde > range.hasta

  const quality = useQuery({
    queryKey: [...businessKeys.dataQuality(businessId), range],
    queryFn: ({ signal }) => fetchDataQuality(businessId, range.desde, range.hasta, signal),
    enabled: !invalid,
  })
  const coverageList = useQuery({
    queryKey: [...businessKeys.dataQuality(businessId), 'coberturas'],
    queryFn: ({ signal }) => listCoverage(businessId, signal),
  })
  const coverageInvalid = coverage.desde && coverage.hasta
    ? coverage.desde > coverage.hasta ? 'La fecha inicial debe ser anterior a la final.'
      : coverage.hasta > yesterday ? 'Solo puedes confirmar días que ya terminaron.' : null
    : null
  const coveragePreview = useQuery({
    queryKey: [...businessKeys.dataQuality(businessId), 'vista-previa', coverage],
    queryFn: ({ signal }) => fetchDataQuality(businessId, coverage.desde, coverage.hasta, signal),
    enabled: Boolean(coverage.desde && coverage.hasta && !coverageInvalid),
  })
  const mutation = useMutation({
    mutationFn: () => confirmCoverage(businessId, coverage.desde, coverage.hasta),
    onSuccess: () => {
      setConfirming(false)
      setCoverage({ desde: '', hasta: '' })
      toast.success('Días confirmados', 'Las predicciones podrán usarlos en la próxima actualización.')
      void queryClient.invalidateQueries({ queryKey: businessKeys.dataQuality(businessId) })
      void queryClient.invalidateQueries({ queryKey: businessKeys.forecast(businessId) })
    },
  })

  const summary = quality.data?.resumen ?? {}
  const preview = coveragePreview.data?.resumen ?? {}

  return (
    <div className="page">
      <PageHeader title="Calidad de datos"
        description="Revisa qué días tienen información completa. Las predicciones solo usan días abiertos con información confirmada." />
      <ImportsNav />

      <section className="card" aria-labelledby="estado-datos">
        <div className="card-header">
          <h2 id="estado-datos">Estado del historial</h2>
          <div className="row">
            <Field label="Desde">{(control) => <input {...control} type="date" className="input input-sm" max={range.hasta} value={range.desde} onChange={(event) => setRange((value) => ({ ...value, desde: event.target.value }))} />}</Field>
            <Field label="Hasta" error={invalid ? 'Rango inválido' : null}>{(control) => <input {...control} type="date" className="input input-sm" value={range.hasta} onChange={(event) => setRange((value) => ({ ...value, hasta: event.target.value }))} />}</Field>
          </div>
        </div>
        <div className="card-body stack">
          {quality.isPending && !invalid ? <LoadingState /> : quality.isError ? <ErrorState error={quality.error} onRetry={() => void quality.refetch()} /> : quality.data && (
            <>
              <Alert tone={quality.data.dias_elegibles >= MINIMUM_DAYS ? 'success' : 'warning'}
                title={`${plural(quality.data.dias_elegibles, 'día útil', 'días útiles')} para predecir en este periodo`}>
                {quality.data.dias_elegibles >= MINIMUM_DAYS
                  ? 'Hay suficiente información para calcular predicciones.'
                  : `Se necesitan al menos ${MINIMUM_DAYS}. Confirma los días sin ventas que realmente no tuvieron ventas e importa el historial que falte.`}
              </Alert>
              <div className="split-even">
                <DayGrid data={quality.data} />
                <ul className="stack-sm" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                  {(Object.keys(DAY_CLASSES) as DayClass[]).map((key) => (
                    <li key={key} className="row" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                      <span aria-hidden="true" style={{ width: 14, height: 14, marginTop: 3, flex: 'none', borderRadius: 3, border: '1px solid var(--color-border)', background: DAY_CLASSES[key].pattern ?? DAY_CLASSES[key].color, backgroundColor: DAY_CLASSES[key].color }} />
                      <span>
                        <strong className="tabular">{formatQuantity(summary[key] ?? 0)}</strong> {DAY_CLASSES[key].label}
                        <span className="text-xs text-muted" style={{ display: 'block' }}>{DAY_CLASSES[key].help}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              {(summary.sin_configurar ?? 0) > 0 && (
                <p className="text-sm text-secondary">
                  ¿Hay días sin configurar? Registra cierres o aperturas pasadas como excepciones en{' '}
                  <Link to={`${basePath}/configuracion/horario`}>Horario y calendario</Link>.
                </p>
              )}
            </>
          )}
        </div>
      </section>

      <section className="card" aria-labelledby="confirmar-dias">
        <div className="card-header"><h2 id="confirmar-dias">Confirmar días sin ventas</h2></div>
        <div className="card-body stack">
          <p className="text-secondary">
            Confirma un periodo cuando estés seguro de que todas sus ventas ya están registradas. Así, los días abiertos sin ventas
            se tomarán como «cero ventas» en lugar de «información faltante». No modifica ventas ni existencias.
          </p>
          <div className="row" style={{ alignItems: 'flex-end' }}>
            <Field label="Desde">{(control) => <input {...control} type="date" className="input" max={yesterday} value={coverage.desde} onChange={(event) => setCoverage((value) => ({ ...value, desde: event.target.value }))} />}</Field>
            <Field label="Hasta" error={coverageInvalid}>{(control) => <input {...control} type="date" className="input" max={yesterday} value={coverage.hasta} onChange={(event) => setCoverage((value) => ({ ...value, hasta: event.target.value }))} />}</Field>
            <Button variant="primary" disabled={!coveragePreview.data} onClick={() => setConfirming(true)}>Revisar y confirmar</Button>
          </div>
          {coveragePreview.isFetching && <p className="text-sm text-muted" role="status">Calculando vista previa…</p>}
          {coveragePreview.data && (
            <p className="text-sm" aria-live="polite">
              En ese periodo: {formatQuantity(preview.con_ventas ?? 0)} días con ventas, {formatQuantity((preview.sin_confirmar ?? 0) + (preview.cero_confirmado ?? 0))} días abiertos sin ventas,
              {' '}{formatQuantity(preview.cerrado ?? 0)} cerrados y {formatQuantity(preview.sin_configurar ?? 0)} sin horario configurado.
            </p>
          )}
        </div>
        <div className="card-footer">
          <h3 className="text-sm" style={{ marginBottom: 'var(--space-2)' }}>Periodos confirmados</h3>
          {coverageList.data?.length ? (
            <ul className="stack-sm" style={{ margin: 0, paddingLeft: 'var(--space-5)' }}>
              {coverageList.data.map((item) => (
                <li key={item.cobertura_id} className="text-sm">
                  <CheckCircle2 aria-hidden="true" width={14} height={14} style={{ display: 'inline', verticalAlign: -2, color: 'var(--color-success)' }} />{' '}
                  {formatDate(item.fecha_desde)} – {formatDate(item.fecha_hasta)} <span className="text-muted">(confirmado el {formatDateTime(item.confirmado_en)})</span>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-muted">Aún no hay periodos confirmados.</p>}
        </div>
      </section>

      <ConfirmDialog
        open={confirming}
        title="¿Confirmar que el periodo está completo?"
        description={`Del ${formatDate(coverage.desde)} al ${formatDate(coverage.hasta)}.`}
        confirmLabel="Confirmar periodo"
        busy={mutation.isPending}
        onConfirm={() => mutation.mutate()}
        onCancel={() => setConfirming(false)}
      >
        <p>
          {formatQuantity((preview.sin_confirmar ?? 0) + (preview.cero_confirmado ?? 0))} días abiertos sin ventas registradas se tomarán como días sin ventas.
          {(preview.sin_configurar ?? 0) > 0 && ` ${plural(preview.sin_configurar ?? 0, 'día sin horario configurado no se usará', 'días sin horario configurado no se usarán')} hasta que registres si abriste.`}
        </p>
        {mutation.error instanceof ApiError && <Alert tone="danger" live="assertive">{mutation.error.message}</Alert>}
      </ConfirmDialog>
    </div>
  )
}
