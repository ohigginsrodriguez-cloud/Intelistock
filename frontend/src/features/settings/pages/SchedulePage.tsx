import { useState } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { businessKeys } from '@/shared/api/keys'
import type { EffectiveDay } from '@/shared/api/types'
import { useBusiness } from '@/shared/context/business'
import { Button, IconButton } from '@/shared/components/ui/Button'
import { Alert, ErrorState, LoadingState } from '@/shared/components/feedback/States'
import { ConfirmDialog } from '@/shared/components/ui/ConfirmDialog'
import { useToast } from '@/shared/context/toast'
import { WEEKDAYS, addDays, endOfMonth, formatDate, isoWeekday, startOfMonth, todayISO } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { countRedundantExceptions, getEffectiveCalendar, simplifyExceptions } from '../api'
import { ExceptionDialog } from '../components/ExceptionDialog'
import { DAY_STATE_LABELS } from '../labels'
import { WeeklyScheduleCard } from '../components/WeeklyScheduleCard'

const CELL_STYLES: Record<EffectiveDay['estado'], React.CSSProperties> = {
  abierto: { background: 'var(--color-success-background)', color: 'var(--color-success)' },
  horario_reducido: { background: 'var(--color-warning-background)', color: 'var(--color-warning)' },
  cerrado: { background: 'var(--color-surface-sunken)', color: 'var(--color-text-secondary)' },
  sin_dato: { background: 'var(--color-surface-muted)', color: 'var(--color-text-muted)' },
  sin_configurar: { background: 'transparent', color: 'var(--color-text-muted)', borderStyle: 'dashed' },
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

const VISIBLE_EXCEPTIONS = 8

function RedundantExceptions() {
  const { businessId } = useBusiness()
  const queryClient = useQueryClient()
  const toast = useToast()
  const [confirming, setConfirming] = useState(false)
  const redundant = useQuery({
    queryKey: [...businessKeys.calendar(businessId), 'redundantes'],
    queryFn: ({ signal }) => countRedundantExceptions(businessId, signal),
  })
  const mutation = useMutation({
    mutationFn: () => simplifyExceptions(businessId),
    onSuccess: (result) => {
      setConfirming(false)
      toast.success(`Se quitaron ${result.eliminadas} fechas repetidas`, 'Esas fechas siguen ahora el horario habitual.')
      void queryClient.invalidateQueries({ queryKey: businessKeys.calendar(businessId) })
    },
  })
  const total = redundant.data?.total ?? 0
  if (total === 0) return null
  return (
    <>
      <Alert tone="info" title={`${total} fechas futuras repiten tu horario habitual`}
        actions={<Button size="sm" onClick={() => setConfirming(true)}>Usar el horario habitual en esas fechas</Button>}>
        Se registraron una por una antes de existir el horario habitual. Si las quitas, esas fechas seguirán tu horario
        y cualquier cambio futuro del horario se aplicará también a ellas. Las fechas pasadas no se modifican.
      </Alert>
      <ConfirmDialog
        open={confirming}
        title="¿Quitar las fechas repetidas?"
        description={`Se quitarán ${total} fechas futuras que coinciden exactamente con tu horario habitual. Las que son diferentes, como festivos, se conservan.`}
        confirmLabel="Quitar fechas repetidas"
        busy={mutation.isPending}
        onConfirm={() => mutation.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </>
  )
}

function MonthCalendar({ month, days, today, onSelect }: {
  month: string
  days: EffectiveDay[]
  today: string
  onSelect: (day: EffectiveDay) => void
}) {
  const leading = isoWeekday(month) - 1
  const cells: (EffectiveDay | null)[] = [...Array.from({ length: leading }, () => null), ...days]
  while (cells.length % 7) cells.push(null)
  const weeks = Array.from({ length: cells.length / 7 }, (_, index) => cells.slice(index * 7, index * 7 + 7))
  return (
    <table className="calendar-table" style={{ width: '100%', tableLayout: 'fixed', borderCollapse: 'separate', borderSpacing: 4 }}>
      <caption className="sr-only">Calendario de {formatDate(month, 'monthYear')}. Elige un día para registrar una excepción.</caption>
      <thead>
        <tr>{WEEKDAYS.map((day) => <th key={day.value} scope="col" abbr={day.long} className="text-xs text-muted" style={{ fontWeight: 500 }}>{day.short}</th>)}</tr>
      </thead>
      <tbody>
        {weeks.map((week, row) => (
          <tr key={row}>
            {week.map((day, column) => day ? (
              <td key={day.fecha} style={{ padding: 0 }}>
                <button
                  type="button"
                  onClick={() => onSelect(day)}
                  aria-label={`${formatDate(day.fecha, 'long')}: ${DAY_STATE_LABELS[day.estado]}${day.origen === 'excepcion' ? ', excepción' : ''}${day.fecha === today ? ', hoy' : ''}`}
                  style={{
                    width: '100%', minHeight: 64, padding: 6, textAlign: 'left', borderRadius: 'var(--radius-md)',
                    border: `1px solid var(--color-border)`, display: 'flex', flexDirection: 'column', justifyContent: 'space-between',
                    outline: day.fecha === today ? '2px solid var(--color-primary)' : undefined, outlineOffset: -2,
                    ...CELL_STYLES[day.estado],
                  }}
                >
                  <span style={{ fontWeight: 600, color: 'var(--color-text-primary)' }} className="tabular">{Number(day.fecha.slice(8))}</span>
                  <span style={{ fontSize: 11, lineHeight: 1.2 }}>
                    {day.origen === 'excepcion' ? '● ' : ''}{DAY_STATE_LABELS[day.estado]}
                  </span>
                </button>
              </td>
            ) : <td key={`vacio-${row}-${column}`} />)}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export default function SchedulePage() {
  useDocumentTitle('Horario y calendario', 'Configuración')
  const { businessId } = useBusiness()
  const today = todayISO()
  const [month, setMonth] = useState(startOfMonth(today))
  const [selected, setSelected] = useState<EffectiveDay | null>(null)

  const calendar = useQuery({
    queryKey: [...businessKeys.calendar(businessId), 'efectivo', month],
    queryFn: ({ signal }) => getEffectiveCalendar(businessId, month, endOfMonth(month), signal),
    placeholderData: keepPreviousData,
  })
  const upcoming = useQuery({
    queryKey: [...businessKeys.calendar(businessId), 'proximas'],
    queryFn: ({ signal }) => getEffectiveCalendar(businessId, today, addDays(today, 120), signal),
  })
  const exceptions = (upcoming.data ?? []).filter((day) => day.origen === 'excepcion')
  const shiftMonth = (delta: number) => setMonth(startOfMonth(addDays(delta > 0 ? endOfMonth(month) : month, delta)))

  return (
    <>
      <WeeklyScheduleCard />
      <RedundantExceptions />

      <div className="split">
        <section className="card" aria-labelledby="calendario-titulo">
          <div className="card-header">
            <h2 id="calendario-titulo">{capitalize(formatDate(month, 'monthYear'))}</h2>
            <div className="row">
              <IconButton label="Mes anterior" onClick={() => shiftMonth(-1)}><ChevronLeft aria-hidden="true" /></IconButton>
              <Button size="sm" onClick={() => setMonth(startOfMonth(today))} disabled={month === startOfMonth(today)}>Hoy</Button>
              <IconButton label="Mes siguiente" onClick={() => shiftMonth(1)}><ChevronRight aria-hidden="true" /></IconButton>
            </div>
          </div>
          <div className="card-body stack">
            {calendar.isPending ? <LoadingState /> : calendar.isError ? <ErrorState error={calendar.error} onRetry={() => void calendar.refetch()} /> : (
              <MonthCalendar month={month} days={calendar.data} today={today} onSelect={setSelected} />
            )}
            <div className="legend">
              <span className="legend-item"><span className="legend-swatch" style={CELL_STYLES.abierto} />Abierto</span>
              <span className="legend-item"><span className="legend-swatch" style={CELL_STYLES.horario_reducido} />Horario reducido</span>
              <span className="legend-item"><span className="legend-swatch" style={CELL_STYLES.cerrado} />Cerrado</span>
              <span className="legend-item"><span className="legend-swatch is-closed" />Sin configurar</span>
              <span className="legend-item">● Excepción</span>
            </div>
          </div>
        </section>

        <section className="card" aria-labelledby="excepciones-titulo">
          <div className="card-header"><h2 id="excepciones-titulo">Próximas excepciones</h2></div>
          <div className="card-body">
            {upcoming.isError ? <ErrorState error={upcoming.error} /> : exceptions.length === 0 ? (
              <p className="text-sm text-muted">No hay excepciones en los próximos meses. Elige un día del calendario para registrar un festivo o un cierre.</p>
            ) : (
              <ul className="stack-sm" style={{ margin: 0, padding: 0, listStyle: 'none' }}>
                {exceptions.slice(0, VISIBLE_EXCEPTIONS).map((day) => (
                  <li key={day.fecha} className="row-between">
                    <span>
                      <span style={{ display: 'block', fontWeight: 500 }}>{formatDate(day.fecha, 'long')}</span>
                      <span className="text-sm text-muted">{DAY_STATE_LABELS[day.estado]}</span>
                    </span>
                    <Button size="sm" onClick={() => setSelected(day)}>Editar</Button>
                  </li>
                ))}
              </ul>
            )}
            {exceptions.length > VISIBLE_EXCEPTIONS && (
              <p className="text-sm text-muted" style={{ marginTop: 'var(--space-3)' }}>
                Y {exceptions.length - VISIBLE_EXCEPTIONS} más en los próximos meses; consúltalas en el calendario.
              </p>
            )}
          </div>
        </section>
      </div>
      {selected && <ExceptionDialog day={selected} onClose={() => setSelected(null)} />}
    </>
  )
}
