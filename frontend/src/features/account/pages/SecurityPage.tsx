import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ApiError } from '@/shared/api/client'
import { useSession } from '@/shared/context/auth'
import { Button } from '@/shared/components/ui/Button'
import { ConfirmDialog } from '@/shared/components/ui/ConfirmDialog'
import { PageHeader } from '@/shared/components/ui/Display'
import { Field } from '@/shared/components/forms/Field'
import { PasswordInput } from '@/shared/components/forms/PasswordInput'
import { Alert, ErrorState } from '@/shared/components/feedback/States'
import { useToast } from '@/shared/context/toast'
import { formatDateTime, plural } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { changePassword, closeOtherSessions, fetchSessionsSummary } from '@/features/auth/api'

const EMPTY = { current_password: '', new_password: '', new_password_confirmation: '' }

function PasswordForm() {
  const session = useSession()
  const toast = useToast()
  const queryClient = useQueryClient()
  const [form, setForm] = useState(EMPTY)
  const [touched, setTouched] = useState(false)
  const mutation = useMutation({
    mutationFn: () => changePassword(form),
    onSuccess: () => {
      setForm(EMPTY)
      setTouched(false)
      toast.success('Contraseña actualizada', 'Se cerraron tus demás sesiones abiertas.')
      void queryClient.invalidateQueries({ queryKey: ['cuenta', 'sesiones'] })
    },
  })
  const errors = {
    current_password: !form.current_password ? 'Escribe tu contraseña actual.' : null,
    new_password: form.new_password.length < 12 ? 'Debe tener al menos 12 caracteres.' : null,
    new_password_confirmation: form.new_password_confirmation !== form.new_password ? 'Las contraseñas no coinciden.' : null,
  }
  const serverError = mutation.error instanceof ApiError ? mutation.error : null
  const submit = (event: FormEvent) => {
    event.preventDefault()
    setTouched(true)
    if (Object.values(errors).some(Boolean) || mutation.isPending) return
    mutation.mutate()
  }
  const set = (key: keyof typeof EMPTY) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [key]: event.target.value }))

  return (
    <section className="card" aria-labelledby="cambiar-contrasena">
      <div className="card-header"><h2 id="cambiar-contrasena">Cambiar contraseña</h2></div>
      <form className="card-body stack" onSubmit={submit} noValidate style={{ maxWidth: 460 }}>
        <input type="text" name="username" autoComplete="username" value={session.usuario.username} readOnly hidden />
        <Field label="Contraseña actual" required
          error={(touched ? errors.current_password : null) ?? (serverError?.status === 400 ? serverError.message : null)}>
          {(control) => <PasswordInput {...control} autoComplete="current-password" value={form.current_password} onChange={set('current_password')} />}
        </Field>
        <Field label="Nueva contraseña" required hint="Usa al menos 12 caracteres. Una frase fácil de recordar funciona bien."
          error={touched ? errors.new_password : null}>
          {(control) => <PasswordInput {...control} autoComplete="new-password" value={form.new_password} onChange={set('new_password')} />}
        </Field>
        <Field label="Confirma la nueva contraseña" required error={touched ? errors.new_password_confirmation : null}>
          {(control) => <PasswordInput {...control} autoComplete="new-password" value={form.new_password_confirmation} onChange={set('new_password_confirmation')} />}
        </Field>
        {serverError && serverError.status !== 400 && <Alert tone="danger" live="assertive">{serverError.message}</Alert>}
        <p className="text-sm text-muted">Al cambiarla, esta sesión sigue abierta y las demás se cierran.</p>
        <div><Button type="submit" variant="primary" loading={mutation.isPending}>Actualizar contraseña</Button></div>
      </form>
    </section>
  )
}

function SessionsCard() {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState(false)
  const query = useQuery({ queryKey: ['cuenta', 'sesiones'], queryFn: ({ signal }) => fetchSessionsSummary(signal) })
  const mutation = useMutation({
    mutationFn: closeOtherSessions,
    onSuccess: (result) => {
      setConfirming(false)
      toast.success(result.sesiones_cerradas ? `Se cerraron ${plural(result.sesiones_cerradas, 'sesión', 'sesiones')}` : 'No había otras sesiones abiertas')
      void queryClient.invalidateQueries({ queryKey: ['cuenta', 'sesiones'] })
    },
  })
  return (
    <section className="card" aria-labelledby="sesiones">
      <div className="card-header"><h2 id="sesiones">Sesiones abiertas</h2></div>
      <div className="card-body stack">
        {query.isError ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : (
          <>
            <dl className="description-list">
              <div><dt>Esta sesión inició</dt><dd>{query.data ? formatDateTime(query.data.actual.creada_en) : '…'}</dd></div>
              <div><dt>Esta sesión vence</dt><dd>{query.data ? formatDateTime(query.data.actual.expira) : '…'}</dd></div>
              <div><dt>Otras sesiones abiertas</dt><dd className="tabular">{query.data ? query.data.otras : '…'}</dd></div>
            </dl>
            <p className="text-sm text-muted">Si iniciaste sesión en un equipo que ya no usas, ciérrala desde aquí.</p>
            <div>
              <Button onClick={() => setConfirming(true)} disabled={!query.data || query.data.otras === 0}>
                Cerrar las demás sesiones
              </Button>
            </div>
            {mutation.isError && <Alert tone="danger" live="assertive">{(mutation.error as ApiError).message}</Alert>}
          </>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        title="¿Cerrar las demás sesiones?"
        description="Se cerrará tu acceso en cualquier otro equipo o navegador. Esta sesión seguirá abierta."
        confirmLabel="Cerrar sesiones"
        busy={mutation.isPending}
        onConfirm={() => mutation.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </section>
  )
}

export default function SecurityPage() {
  useDocumentTitle('Seguridad')
  return (
    <>
      <PageHeader title="Seguridad" description="Protege el acceso a tu cuenta." />
      <PasswordForm />
      <SessionsCard />
    </>
  )
}
