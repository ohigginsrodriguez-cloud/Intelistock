import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { ApiError } from '@/shared/api/client'
import { businessKeys } from '@/shared/api/keys'
import type { CalendarException, EffectiveDay } from '@/shared/api/types'
import { useBusiness } from '@/shared/context/business'
import { Button } from '@/shared/components/ui/Button'
import { Dialog } from '@/shared/components/ui/Dialog'
import { Field } from '@/shared/components/forms/Field'
import { Alert } from '@/shared/components/feedback/States'
import { useToast } from '@/shared/context/toast'
import { formatDate } from '@/shared/lib/format'
import { deleteException, saveException } from '../api'
import { DAY_STATE_LABELS } from '../labels'


/** Crear, cambiar o quitar la excepción de una fecha. */
export function ExceptionDialog({ day, onClose }: { day: EffectiveDay; onClose: () => void }) {
  const { businessId } = useBusiness()
  const queryClient = useQueryClient()
  const toast = useToast()
  const isException = day.origen === 'excepcion'
  const [estado, setEstado] = useState<CalendarException['estado']>(
    isException && day.estado !== 'sin_configurar' ? day.estado : 'cerrado',
  )
  const [hours, setHours] = useState(day.minutos_operativos && isException ? String(day.minutos_operativos / 60) : '')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: businessKeys.calendar(businessId) })
    void queryClient.invalidateQueries({ queryKey: businessKeys.dataQuality(businessId) })
    void queryClient.invalidateQueries({ queryKey: businessKeys.forecast(businessId) })
  }
  const hoursError = hours && (!/^\d+(\.\d+)?$/.test(hours) || Number(hours) <= 0 || Number(hours) > 24) ? 'Entre 0.5 y 24 horas.' : null
  const save = useMutation({
    mutationFn: () => saveException(businessId, {
      fecha: day.fecha, estado,
      minutos_operativos: hours && (estado === 'abierto' || estado === 'horario_reducido') ? Math.round(Number(hours) * 60) : null,
    }),
    onSuccess: () => { toast.success('Fecha actualizada', formatDate(day.fecha, 'long')); invalidate(); onClose() },
  })
  const remove = useMutation({
    mutationFn: () => deleteException(businessId, day.fecha),
    onSuccess: () => { toast.success('Excepción eliminada', 'La fecha vuelve a seguir el horario habitual.'); invalidate(); onClose() },
  })
  const busy = save.isPending || remove.isPending
  const error = (save.error ?? remove.error) as ApiError | null

  return (
    <Dialog open title={formatDate(day.fecha, 'long')} onClose={onClose} busy={busy}
      description={isException
        ? `Excepción registrada: ${DAY_STATE_LABELS[day.estado]}.`
        : day.origen === 'horario' ? `Según el horario habitual: ${DAY_STATE_LABELS[day.estado]}.` : 'Esta fecha no tiene horario configurado.'}
      footer={confirmDelete ? (
        <>
          <span className="grow text-sm">¿Quitar la excepción de esta fecha?</span>
          <Button onClick={() => setConfirmDelete(false)} disabled={busy}>No</Button>
          <Button variant="danger" loading={remove.isPending} onClick={() => remove.mutate()}>Sí, quitar</Button>
        </>
      ) : (
        <>
          {isException && <Button variant="danger-ghost" onClick={() => setConfirmDelete(true)} disabled={busy}>Quitar excepción</Button>}
          <span className="grow" />
          <Button onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button variant="primary" loading={save.isPending} disabled={Boolean(hoursError)} onClick={() => save.mutate()}>Guardar</Button>
        </>
      )}
    >
      <Field label="¿Cómo operó o operará este día?" required>
        {(control) => (
          <select {...control} className="select" value={estado} onChange={(event) => setEstado(event.target.value as CalendarException['estado'])}>
            <option value="cerrado">Cerrado (festivo, vacaciones, cierre)</option>
            <option value="abierto">Abierto</option>
            <option value="horario_reducido">Horario reducido</option>
            <option value="sin_dato">Sin información</option>
          </select>
        )}
      </Field>
      {(estado === 'abierto' || estado === 'horario_reducido') && (
        <Field label="Horas de operación" optional error={hoursError}>
          {(control) => <input {...control} className="input tabular" inputMode="decimal" style={{ maxWidth: 120 }} value={hours} onChange={(event) => setHours(event.target.value)} />}
        </Field>
      )}
      <p className="text-sm text-muted">Una excepción tiene prioridad sobre el horario habitual y no se modifica al cambiar el horario.</p>
      {error && <Alert tone="danger" live="assertive">{error.message}</Alert>}
    </Dialog>
  )
}
