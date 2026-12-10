import { useState } from 'react'
import { useParams } from 'react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/shared/api/client'
import { platformKeys } from '@/shared/api/keys'
import { useAuth } from '@/shared/context/auth'
import { Button, ButtonLink } from '@/shared/components/ui/Button'
import { ConfirmDialog } from '@/shared/components/ui/ConfirmDialog'
import { Badge, PageHeader } from '@/shared/components/ui/Display'
import { Field } from '@/shared/components/forms/Field'
import { Alert, EmptyState, ErrorState, LoadingState } from '@/shared/components/feedback/States'
import { useToast } from '@/shared/context/toast'
import { formatDate, formatDateTime, formatQuantity } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { getBusiness, updateSubscription } from '../api'
import { ACCESS, PLATFORM_ACTIONS, PROXIMITY } from '../labels'

export default function BusinessDetailPage() {
  const params = useParams()
  const id = Number(params.businessId)
  const queryClient = useQueryClient()
  const toast = useToast()
  const { refresh } = useAuth()
  const detail = useQuery({ queryKey: platformKeys.business(id), queryFn: ({ signal }) => getBusiness(id, signal), enabled: Number.isInteger(id) })
  useDocumentTitle(detail.data?.nombre ?? 'Negocio', 'Consola')
  const [expiry, setExpiry] = useState<string | null>(null)
  const [suspending, setSuspending] = useState(false)

  const mutation = useMutation({
    mutationFn: (data: Parameters<typeof updateSubscription>[1]) => updateSubscription(id, data),
    onSuccess: () => {
      toast.success('Suscripción actualizada')
      setSuspending(false)
      setExpiry(null)
      void queryClient.invalidateQueries({ queryKey: platformKeys.all })
      // Si la cuenta también pertenece al negocio, su acceso cambia.
      void refresh()
    },
  })

  if (detail.isPending) return <div className="page"><LoadingState /></div>
  if (detail.isError) {
    if (detail.error instanceof ApiError && detail.error.kind === 'not_found') {
      return <div className="page page-narrow"><div className="card"><EmptyState title="Negocio no encontrado" action={<ButtonLink to="/admin/negocios">Ver negocios</ButtonLink>} /></div></div>
    }
    return <div className="page"><ErrorState error={detail.error} onRetry={() => void detail.refetch()} /></div>
  }
  const data = detail.data
  const suspended = data.estado_suscripcion === 'suspendido'
  const expiryValue = expiry ?? data.suscripcion_vence_el ?? ''

  return (
    <div className="page">
      <PageHeader title={data.nombre}
        description={`Registrado ${data.fecha_registro ? formatDate(data.fecha_registro) : 'sin fecha'} · ${data.origen === 'invitacion' ? 'Creado por invitación' : 'Aprovisionado desde el servidor'}`}>
        <div className="row"><Badge tone={ACCESS[data.estado_acceso].tone}>{ACCESS[data.estado_acceso].label}</Badge>
          <Badge tone={PROXIMITY[data.proximidad_vencimiento].tone}>{PROXIMITY[data.proximidad_vencimiento].label}</Badge></div>
      </PageHeader>

      <div className="split-even">
        <section className="card" aria-labelledby="suscripcion-titulo">
          <div className="card-header"><h2 id="suscripcion-titulo">Suscripción</h2></div>
          <div className="card-body stack">
            <dl className="description-list">
              <div><dt>Acceso</dt><dd>{ACCESS[data.estado_acceso].label}</dd></div>
              <div><dt>Vence</dt><dd>{data.suscripcion_vence_el ? `${formatDate(data.suscripcion_vence_el)}${data.dias_para_vencer !== null && data.dias_para_vencer >= 0 ? ` (en ${data.dias_para_vencer} días)` : ''}` : 'Sin fecha'}</dd></div>
            </dl>
            <form className="row" style={{ alignItems: 'flex-end' }} onSubmit={(event) => {
              event.preventDefault()
              mutation.mutate({ suscripcion_vence_el: expiryValue || null })
            }}>
              <Field label="Fecha de vencimiento" hint="Déjala vacía para no tener vencimiento.">
                {(control) => <input {...control} type="date" className="input" value={expiryValue} onChange={(event) => setExpiry(event.target.value)} />}
              </Field>
              <Button type="submit" loading={mutation.isPending && !suspending} disabled={(expiry ?? data.suscripcion_vence_el ?? '') === (data.suscripcion_vence_el ?? '')}>Guardar fecha</Button>
            </form>
            <div className="row-between" style={{ borderTop: '1px solid var(--color-border)', paddingTop: 'var(--space-4)' }}>
              <span className="text-sm text-secondary">{suspended ? 'El negocio no puede operar hasta reactivarlo.' : 'Suspender bloquea el acceso del equipo; los datos se conservan.'}</span>
              {suspended
                ? <Button variant="primary" loading={mutation.isPending} onClick={() => mutation.mutate({ estado_suscripcion: 'activo' })}>Reactivar</Button>
                : <Button variant="danger" onClick={() => setSuspending(true)}>Suspender</Button>}
            </div>
            {mutation.error instanceof ApiError && <Alert tone="danger" live="assertive">{mutation.error.message}</Alert>}
          </div>
        </section>

        <section className="card" aria-labelledby="equipo-negocio">
          <div className="card-header"><h2 id="equipo-negocio">Equipo ({formatQuantity(data.integrantes.length)})</h2></div>
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th scope="col">Usuario</th><th scope="col">Perfil</th><th scope="col">Cuenta</th></tr></thead>
              <tbody>
                {data.integrantes.map((member) => (
                  <tr key={member.usuario_id}>
                    <td className="cell-title">{member.username}</td>
                    <td>{member.rol === 'administrador' ? 'Administrador' : 'Operador'}</td>
                    <td>{member.activo ? <Badge tone="success">Activa</Badge> : <Badge>Desactivada</Badge>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="card-footer text-sm text-muted">{formatQuantity(data.total_productos)} productos activos · {formatQuantity(data.total_tickets)} tickets registrados</div>
        </section>
      </div>

      <section className="card" aria-labelledby="historial-admin">
        <div className="card-header"><h2 id="historial-admin">Historial administrativo</h2></div>
        <ul className="card-body stack-sm" style={{ margin: 0, listStyle: 'none' }}>
          {data.eventos.length === 0 && <li className="text-sm text-muted">Sin eventos administrativos.</li>}
          {data.eventos.map((event) => (
            <li key={event.evento_id} className="row-between text-sm">
              <span>{PLATFORM_ACTIONS[event.accion] ?? event.accion}{event.usuario_nombre ? ` · ${event.usuario_nombre}` : ''}</span>
              <span className="text-muted">{formatDateTime(event.fecha_hora)}</span>
            </li>
          ))}
        </ul>
        <div className="card-footer text-xs text-muted">Tu consulta de este detalle quedó registrada en la auditoría.</div>
      </section>

      <ConfirmDialog
        open={suspending}
        title={`¿Suspender ${data.nombre}?`}
        description="Su equipo no podrá registrar ventas ni consultar información hasta que lo reactives. No se borra ningún dato."
        confirmLabel="Suspender negocio"
        tone="danger"
        busy={mutation.isPending}
        onConfirm={() => mutation.mutate({ estado_suscripcion: 'suspendido' })}
        onCancel={() => setSuspending(false)}
      />
    </div>
  )
}
