import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/shared/api/client'
import { businessKeys } from '@/shared/api/keys'
import type { ScheduleDay, ScheduleState, ScheduleVersion } from '@/shared/api/types'
import { useBusiness } from '@/shared/context/business'
import { Button } from '@/shared/components/ui/Button'
import { Badge } from '@/shared/components/ui/Display'
import { Field } from '@/shared/components/forms/Field'
import { Alert, ErrorState, LoadingState } from '@/shared/components/feedback/States'
import { useToast } from '@/shared/context/toast'
import { WEEKDAYS, formatDate, formatMinutes, todayISO } from '@/shared/lib/format'
import { getSchedule, saveSchedule } from '../api'

const STATE_LABELS: Record<ScheduleState, string> = {
  abierto: 'Abierto', horario_reducido: 'Horario reducido', cerrado: 'Cerrado',
}

interface DraftDay { estado: ScheduleState | ''; horas: string }

function toDraft(version: ScheduleVersion | null): DraftDay[] {
  return WEEKDAYS.map((day) => {
    const found = version?.dias.find((item) => item.dia_semana === day.value)
    return {
      estado: found?.estado ?? '',
      horas: found?.minutos_operativos ? String(found.minutos_operativos / 60) : '',
    }
  })
}

function ScheduleSummary({ version }: { version: ScheduleVersion }) {
  return (
    <ul className="row" style={{ margin: 0, padding: 0, listStyle: 'none', gap: 'var(--space-2)' }}>
      {WEEKDAYS.map((day) => {
        const found = version.dias.find((item) => item.dia_semana === day.value)
        const closed = found?.estado === 'cerrado'
        return (
          <li key={day.value}>
            <Badge tone={closed ? 'neutral' : found?.estado === 'horario_reducido' ? 'warning' : 'success'}>
              {day.short}: {found ? STATE_LABELS[found.estado] : '—'}
              {found?.minutos_operativos ? ` (${formatMinutes(found.minutos_operativos)})` : ''}
            </Badge>
          </li>
        )
      })}
    </ul>
  )
}

export function WeeklyScheduleCard() {
  const { businessId } = useBusiness()
  const queryClient = useQueryClient()
  const toast = useToast()
  const today = todayISO()
  const schedule = useQuery({ queryKey: [...businessKeys.calendar(businessId), 'horario'], queryFn: ({ signal }) => getSchedule(businessId, signal) })
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<DraftDay[]>(() => toDraft(null))
  const [from, setFrom] = useState(today)
  const [touched, setTouched] = useState(false)

  const mutation = useMutation({
    mutationFn: () => saveSchedule(businessId, from, draft.map((day, index): ScheduleDay => ({
      dia_semana: index + 1,
      estado: day.estado as ScheduleState,
      minutos_operativos: day.estado !== 'cerrado' && day.horas ? Math.round(Number(day.horas) * 60) : null,
    }))),
    onSuccess: () => {
      toast.success('Horario guardado', from === today ? 'Aplica desde hoy.' : `Aplicará desde el ${formatDate(from)}.`)
      setEditing(false)
      void queryClient.invalidateQueries({ queryKey: businessKeys.calendar(businessId) })
      void queryClient.invalidateQueries({ queryKey: businessKeys.dashboard(businessId) })
      void queryClient.invalidateQueries({ queryKey: businessKeys.forecast(businessId) })
    },
  })

  const dayErrors = draft.map((day) => {
    if (!day.estado) return 'Elige si abre o cierra.'
    if (day.horas && (!/^\d+(\.\d+)?$/.test(day.horas) || Number(day.horas) <= 0 || Number(day.horas) > 24)) return 'Entre 0.5 y 24 horas.'
    return null
  })
  const fromError = !from ? 'Elige la fecha de inicio.' : from < today ? 'No puede ser anterior a hoy.' : null
  const valid = !fromError && dayErrors.every((error) => error === null)

  const startEditing = () => {
    setDraft(toDraft(schedule.data?.vigente ?? null))
    setFrom(today)
    setTouched(false)
    mutation.reset()
    setEditing(true)
  }

  if (schedule.isPending) return <section className="card"><LoadingState /></section>
  if (schedule.isError) return <section className="card"><ErrorState error={schedule.error} onRetry={() => void schedule.refetch()} /></section>
  const { vigente, programados } = schedule.data

  return (
    <section className="card" aria-labelledby="horario-titulo">
      <div className="card-header">
        <div>
          <h2 id="horario-titulo">Horario habitual</h2>
          <p className="text-sm text-muted">Los días que normalmente abre tu negocio. Se aplica automáticamente a las fechas futuras.</p>
        </div>
        {!editing && <Button variant={vigente ? 'secondary' : 'primary'} onClick={startEditing}>{vigente ? 'Cambiar horario' : 'Configurar horario'}</Button>}
      </div>
      <div className="card-body stack">
        {!editing && (vigente ? (
          <>
            <p className="text-sm text-secondary">Vigente desde el {formatDate(vigente.vigente_desde)}.</p>
            <ScheduleSummary version={vigente} />
          </>
        ) : (
          <Alert tone="warning" title="Aún no hay horario habitual">
            Sin horario, IntelliStock no sabe qué días abres y no puede estimar los próximos días de venta.
          </Alert>
        ))}
        {!editing && programados.map((version) => (
          <div key={version.horario_id} className="stack-sm">
            <p className="text-sm"><Badge tone="info">Programado</Badge> Desde el {formatDate(version.vigente_desde)}:</p>
            <ScheduleSummary version={version} />
          </div>
        ))}

        {editing && (
          <form className="stack" noValidate onSubmit={(event) => {
            event.preventDefault()
            setTouched(true)
            if (valid && !mutation.isPending) mutation.mutate()
          }}>
            <div className="table-wrap">
              <table className="table">
                <thead><tr><th scope="col">Día</th><th scope="col">Estado</th><th scope="col">Horas de operación <span className="field-optional">(opcional)</span></th></tr></thead>
                <tbody>
                  {WEEKDAYS.map((day, index) => {
                    const value = draft[index] ?? { estado: '', horas: '' }
                    const error = touched ? dayErrors[index] : null
                    return (
                      <tr key={day.value}>
                        <th scope="row" style={{ background: 'none', fontSize: 'var(--text-base)', color: 'inherit' }}>{day.long}</th>
                        <td>
                          <select className="select input-sm" aria-label={`Estado del ${day.long.toLowerCase()}`} value={value.estado}
                            aria-invalid={error ? true : undefined}
                            onChange={(event) => setDraft((current) => current.map((item, position) => position === index
                              ? { ...item, estado: event.target.value as ScheduleState, horas: event.target.value === 'cerrado' ? '' : item.horas } : item))}>
                            <option value="" disabled>Elige…</option>
                            <option value="abierto">Abierto</option>
                            <option value="horario_reducido">Horario reducido</option>
                            <option value="cerrado">Cerrado</option>
                          </select>
                          {error && <span className="field-error" style={{ display: 'block' }}>{error}</span>}
                        </td>
                        <td>
                          <input className="input input-sm tabular" inputMode="decimal" style={{ width: 96 }}
                            aria-label={`Horas de operación del ${day.long.toLowerCase()}`} disabled={value.estado === 'cerrado'}
                            value={value.horas} placeholder="—"
                            onChange={(event) => setDraft((current) => current.map((item, position) => position === index ? { ...item, horas: event.target.value } : item))} />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <Field label="Aplicar desde" required error={touched ? fromError : null}
              hint="Los días anteriores conservan su configuración. Para corregir días pasados, registra excepciones en el calendario.">
              {(control) => <input {...control} type="date" className="input" style={{ maxWidth: 200 }} min={today} value={from} onChange={(event) => setFrom(event.target.value)} />}
            </Field>
            <p className="text-sm text-muted">Las excepciones registradas en el calendario se respetan siempre: el horario no las sustituye.</p>
            {mutation.error instanceof ApiError && <Alert tone="danger" live="assertive">{mutation.error.message}</Alert>}
            <div className="form-actions">
              <Button onClick={() => setEditing(false)} disabled={mutation.isPending}>Cancelar</Button>
              <Button type="submit" variant="primary" loading={mutation.isPending}>Guardar horario</Button>
            </div>
          </form>
        )}
      </div>
    </section>
  )
}
