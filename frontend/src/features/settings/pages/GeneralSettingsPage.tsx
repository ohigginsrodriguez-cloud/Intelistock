import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/shared/api/client'
import { businessKeys } from '@/shared/api/keys'
import { useAuth } from '@/shared/context/auth'
import { useBusiness } from '@/shared/context/business'
import { Button } from '@/shared/components/ui/Button'
import { Badge } from '@/shared/components/ui/Display'
import { Field } from '@/shared/components/forms/Field'
import { Alert, ErrorState, LoadingState } from '@/shared/components/feedback/States'
import { useToast } from '@/shared/context/toast'
import { formatDate } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { getBusiness, renameBusiness } from '../api'

function NameForm({ initial }: { initial: string }) {
  const { businessId } = useBusiness()
  const { refresh } = useAuth()
  const queryClient = useQueryClient()
  const toast = useToast()
  const [name, setName] = useState(initial)
  const [touched, setTouched] = useState(false)
  const mutation = useMutation({
    mutationFn: () => renameBusiness(businessId, name.trim()),
    onSuccess: () => {
      toast.success('Nombre actualizado')
      void queryClient.invalidateQueries({ queryKey: businessKeys.info(businessId) })
      void refresh()
    },
  })
  const error = touched && !name.trim() ? 'Escribe el nombre del negocio.' : null
  const submit = (event: FormEvent) => {
    event.preventDefault()
    setTouched(true)
    if (name.trim() && name.trim() !== initial && !mutation.isPending) mutation.mutate()
  }
  return (
    <form className="stack" onSubmit={submit} noValidate style={{ maxWidth: 460 }}>
      <Field label="Nombre del negocio" required hint="Así aparece en la aplicación para todo tu equipo." error={error}>
        {(control) => <input {...control} className="input" maxLength={150} value={name} onChange={(event) => setName(event.target.value)} />}
      </Field>
      {mutation.error instanceof ApiError && <Alert tone="danger" live="assertive">{mutation.error.message}</Alert>}
      <div><Button type="submit" variant="primary" loading={mutation.isPending} disabled={name.trim() === initial}>Guardar</Button></div>
    </form>
  )
}

export default function GeneralSettingsPage() {
  useDocumentTitle('General', 'Configuración')
  const { businessId } = useBusiness()
  const info = useQuery({ queryKey: businessKeys.info(businessId), queryFn: ({ signal }) => getBusiness(businessId, signal) })
  if (info.isPending) return <LoadingState />
  if (info.isError) return <ErrorState error={info.error} onRetry={() => void info.refetch()} />
  const data = info.data
  return (
    <>
      <section className="card" aria-labelledby="datos-negocio">
        <div className="card-header"><h2 id="datos-negocio">Datos del negocio</h2></div>
        <div className="card-body"><NameForm key={data.nombre} initial={data.nombre} /></div>
      </section>
      <section className="card" aria-labelledby="operacion-negocio">
        <div className="card-header"><h2 id="operacion-negocio">Operación</h2></div>
        <div className="card-body stack">
          <dl className="description-list">
            <div><dt>Moneda</dt><dd>Peso mexicano (MXN)</dd></div>
            <div><dt>Zona horaria</dt><dd>Centro de México</dd></div>
            <div><dt>Suscripción</dt><dd>
              {data.estado_suscripcion === 'suspendido' ? <Badge tone="danger">Suspendida</Badge> : <Badge tone="success">Activa</Badge>}
              {data.suscripcion_vence_el && <span className="text-sm text-muted"> · vence el {formatDate(data.suscripcion_vence_el)}</span>}
            </dd></div>
          </dl>
          <p className="text-sm text-muted">
            Por ahora IntelliStock opera en pesos mexicanos y con el horario del centro de México. Para cambios de suscripción,
            comunícate con la administración de IntelliStock.
          </p>
        </div>
      </section>
    </>
  )
}
