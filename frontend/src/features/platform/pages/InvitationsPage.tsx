import { useRef, useState, type FormEvent } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, MailPlus } from 'lucide-react'
import { ApiError } from '@/shared/api/client'
import { platformKeys } from '@/shared/api/keys'
import type { Invitation, InvitationState } from '@/shared/api/types'
import { Button } from '@/shared/components/ui/Button'
import { ConfirmDialog } from '@/shared/components/ui/ConfirmDialog'
import { Badge, PageHeader, Pagination } from '@/shared/components/ui/Display'
import { Field } from '@/shared/components/forms/Field'
import { Alert, EmptyState, ErrorState, SkeletonRows } from '@/shared/components/feedback/States'
import { useToast } from '@/shared/context/toast'
import { formatDateTime } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { useUrlState } from '@/shared/hooks/useUrlState'
import { createInvitation, listInvitations, revokeInvitation } from '../api'
import { INVITATION } from '../labels'

const PAGE_SIZE = 25
const DEFAULTS = { estado: '' }

function CreateInvitation() {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [hours, setHours] = useState('48')
  const [link, setLink] = useState<{ url: string; expira: string } | null>(null)
  const [copied, setCopied] = useState<'si' | 'manual' | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const mutation = useMutation({
    mutationFn: () => createInvitation({ nombre_negocio_sugerido: name.trim() || undefined, horas_vigencia: Number(hours) }),
    onSuccess: (data) => {
      const url = new URL('/activar', window.location.origin)
      url.searchParams.set('invite', data.token)
      // El enlace solo se muestra ahora; después solo existe su huella.
      setLink({ url: url.toString(), expira: data.expira_en })
      setName('')
      setCopied(null)
      void queryClient.invalidateQueries({ queryKey: platformKeys.all })
    },
  })
  const copy = async () => {
    if (!link) return
    try {
      await navigator.clipboard.writeText(link.url)
      setCopied('si')
    } catch {
      inputRef.current?.select()
      setCopied('manual')
    }
  }
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!mutation.isPending) mutation.mutate()
  }
  return (
    <section className="card" aria-labelledby="nueva-invitacion">
      <div className="card-header"><h2 id="nueva-invitacion">Nueva invitación</h2></div>
      <div className="card-body stack">
        <p className="text-secondary">Genera un enlace de un solo uso para que una persona cree su negocio y su cuenta de administrador.</p>
        <form className="row" style={{ alignItems: 'flex-end' }} onSubmit={submit}>
          <Field label="Nombre sugerido del negocio" optional className="grow">
            {(control) => <input {...control} className="input" maxLength={150} value={name} onChange={(event) => setName(event.target.value)} />}
          </Field>
          <Field label="Vigencia">
            {(control) => (
              <select {...control} className="select" value={hours} onChange={(event) => setHours(event.target.value)}>
                <option value="24">24 horas</option>
                <option value="48">48 horas</option>
                <option value="168">7 días</option>
              </select>
            )}
          </Field>
          <Button type="submit" variant="primary" icon={<MailPlus aria-hidden="true" />} loading={mutation.isPending}>Generar enlace</Button>
        </form>
        {mutation.error instanceof ApiError && <Alert tone="danger" live="assertive">{mutation.error.message}</Alert>}
        {link && (
          <Alert tone="success" title="Enlace generado" live="polite">
            <p>Compártelo por un medio privado. Por seguridad, no se podrá volver a mostrar. Vence el {formatDateTime(link.expira)}.</p>
            <div className="row" style={{ marginTop: 'var(--space-2)' }}>
              <input ref={inputRef} className="input mono grow" readOnly value={link.url} aria-label="Enlace de invitación" onFocus={(event) => event.target.select()} />
              <Button icon={<Copy aria-hidden="true" />} onClick={copy}>Copiar</Button>
            </div>
            {copied === 'si' && <p role="status">Enlace copiado.</p>}
            {copied === 'manual' && <p role="status">No se pudo copiar automáticamente; el enlace quedó seleccionado.</p>}
          </Alert>
        )}
      </div>
    </section>
  )
}

export default function InvitationsPage() {
  useDocumentTitle('Invitaciones', 'Consola')
  const queryClient = useQueryClient()
  const toast = useToast()
  const { values, offset, set } = useUrlState(DEFAULTS)
  const [revoking, setRevoking] = useState<Invitation | null>(null)
  const invitations = useQuery({
    queryKey: [...platformKeys.invitations, values, offset],
    queryFn: ({ signal }) => listInvitations(values.estado as InvitationState | '', offset, PAGE_SIZE, signal),
    placeholderData: keepPreviousData,
  })
  const revoke = useMutation({
    mutationFn: (id: number) => revokeInvitation(id),
    onSuccess: () => {
      toast.success('Invitación revocada')
      setRevoking(null)
      void queryClient.invalidateQueries({ queryKey: platformKeys.all })
    },
  })

  return (
    <div className="page">
      <PageHeader title="Invitaciones" description="Enlaces para dar de alta nuevos negocios." />
      <CreateInvitation />
      <section className="card" aria-label="Invitaciones emitidas">
        <div className="filter-bar">
          <Field label="Estado">
            {(control) => (
              <select {...control} className="select" value={values.estado} onChange={(event) => set({ estado: event.target.value })}>
                <option value="">Todas</option>
                <option value="pendiente">Pendientes</option>
                <option value="usada">Usadas</option>
                <option value="expirada">Expiradas</option>
                <option value="revocada">Revocadas</option>
              </select>
            )}
          </Field>
        </div>
        {invitations.isError ? <ErrorState error={invitations.error} onRetry={() => void invitations.refetch()} />
          : invitations.data?.total === 0 ? <EmptyState title="No hay invitaciones" /> : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr><th scope="col">Negocio</th><th scope="col">Estado</th><th scope="col" className="hide-sm">Creada</th><th scope="col">Vence</th><th scope="col" className="actions"><span className="sr-only">Acciones</span></th></tr>
                </thead>
                {invitations.isPending ? <SkeletonRows columns={5} /> : (
                  <tbody>
                    {invitations.data?.items.map((item) => (
                      <tr key={item.invitacion_id}>
                        <td>
                          <span className="cell-title">{item.negocio_creado_nombre ?? item.nombre_negocio_sugerido ?? 'Sin nombre sugerido'}</span>
                          {item.creado_por_nombre && <span className="cell-sub">Creada por {item.creado_por_nombre}</span>}
                        </td>
                        <td><Badge tone={INVITATION[item.estado].tone}>{INVITATION[item.estado].label}</Badge></td>
                        <td className="hide-sm">{formatDateTime(item.creado_en)}</td>
                        <td>{formatDateTime(item.expira_en)}</td>
                        <td className="actions">
                          {item.estado === 'pendiente' && <Button size="sm" variant="danger-ghost" onClick={() => setRevoking(item)}>Revocar</Button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                )}
              </table>
            </div>
          )}
        {invitations.data && <Pagination offset={offset} limit={PAGE_SIZE} total={invitations.data.total} onChange={(next) => set({ offset: next })} />}
      </section>
      <ConfirmDialog
        open={revoking !== null}
        title="¿Revocar la invitación?"
        description="El enlace dejará de funcionar de inmediato."
        confirmLabel="Revocar"
        tone="danger"
        busy={revoke.isPending}
        onConfirm={() => revoking && revoke.mutate(revoking.invitacion_id)}
        onCancel={() => setRevoking(null)}
      >
        {revoke.error instanceof ApiError && <Alert tone="danger" live="assertive">{revoke.error.message}</Alert>}
      </ConfirmDialog>
    </div>
  )
}
