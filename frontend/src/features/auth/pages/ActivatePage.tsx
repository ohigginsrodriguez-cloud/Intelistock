import { useState, type FormEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useMutation, useQuery } from '@tanstack/react-query'
import { ApiError } from '@/shared/api/client'
import { useAuth } from '@/shared/context/auth'
import { Button } from '@/shared/components/ui/Button'
import { Field } from '@/shared/components/forms/Field'
import { Alert } from '@/shared/components/feedback/States'
import { formatDateTime } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { AuthScreen } from '../components/AuthScreen'
import { PasswordInput } from '@/shared/components/forms/PasswordInput'
import { activateInvitation, validateInvitation } from '../api'

const USERNAME = /^[a-z0-9_.-]{3,80}$/

export default function ActivatePage() {
  useDocumentTitle('Activar cuenta')
  const [params] = useSearchParams()
  const { signIn } = useAuth()
  const navigate = useNavigate()
  const [token, setToken] = useState(params.get('invite')?.trim() ?? '')
  const [form, setForm] = useState({ nombre_negocio: '', username: '', password: '', confirmation: '' })
  const [touched, setTouched] = useState(false)

  const invitation = useQuery({
    queryKey: ['invitacion', token],
    queryFn: ({ signal }) => validateInvitation(token, signal),
    enabled: token.length >= 16,
    retry: false,
  })

  const activation = useMutation({
    mutationFn: () => activateInvitation({
      token,
      nombre_negocio: form.nombre_negocio.trim() || invitation.data?.nombre_negocio_sugerido || '',
      username: form.username.trim().toLowerCase(),
      password: form.password,
    }),
    onSuccess: (session) => {
      signIn(session)
      navigate('/', { replace: true })
    },
  })

  const username = form.username.trim().toLowerCase()
  const errors = {
    nombre_negocio: !(form.nombre_negocio.trim() || invitation.data?.nombre_negocio_sugerido) ? 'Escribe el nombre del negocio.' : null,
    username: !USERNAME.test(username) ? 'Usa de 3 a 80 letras minúsculas, números, punto, guion o guion bajo.' : null,
    password: form.password.length < 12 ? 'Debe tener al menos 12 caracteres.' : null,
    confirmation: form.confirmation !== form.password ? 'Las contraseñas no coinciden.' : null,
  }
  const valid = Object.values(errors).every((value) => value === null)

  const submit = (event: FormEvent) => {
    event.preventDefault()
    setTouched(true)
    if (valid && invitation.isSuccess && !activation.isPending) activation.mutate()
  }

  const invitationError = invitation.error instanceof ApiError ? invitation.error.message : null
  const activationError = activation.error instanceof ApiError ? activation.error : null
  const update = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [key]: event.target.value }))

  return (
    <AuthScreen>
      <header>
        <h1>Activar cuenta</h1>
        <p>Crea tu negocio y tu acceso de administrador con la invitación que recibiste.</p>
      </header>
      <form className="stack" onSubmit={submit} noValidate>
        <Field label="Código de invitación" required hint={invitation.isSuccess ? `Válida hasta ${formatDateTime(invitation.data.expira_en)}` : 'Viene incluido en el enlace que te enviaron.'}
          error={invitationError}>
          {(control) => (
            <input {...control} className="input" autoComplete="off" spellCheck={false}
              value={token} onChange={(event) => setToken(event.target.value.trim())} />
          )}
        </Field>
        {invitation.isFetching && <p className="text-sm text-muted" role="status">Validando invitación…</p>}
        <Field label="Nombre del negocio" required error={touched ? errors.nombre_negocio : null}>
          {(control) => (
            <input {...control} className="input" autoComplete="organization"
              placeholder={invitation.data?.nombre_negocio_sugerido ?? ''}
              value={form.nombre_negocio} onChange={update('nombre_negocio')} />
          )}
        </Field>
        <Field label="Usuario" required hint="Lo usarás para iniciar sesión." error={touched ? errors.username : activationError?.fieldErrors.username ?? null}>
          {(control) => (
            <input {...control} className="input" autoComplete="username" autoCapitalize="none"
              value={form.username} onChange={update('username')} />
          )}
        </Field>
        <Field label="Contraseña" required hint="Mínimo 12 caracteres." error={touched ? errors.password : null}>
          {(control) => <PasswordInput {...control} autoComplete="new-password" value={form.password} onChange={update('password')} />}
        </Field>
        <Field label="Confirma la contraseña" required error={touched ? errors.confirmation : null}>
          {(control) => <PasswordInput {...control} autoComplete="new-password" value={form.confirmation} onChange={update('confirmation')} />}
        </Field>
        {activationError && <Alert tone="danger" live="assertive">{activationError.message}</Alert>}
        <Button type="submit" variant="primary" size="lg" block loading={activation.isPending} disabled={!invitation.isSuccess}>
          Activar y entrar
        </Button>
      </form>
      <p className="text-sm text-secondary">¿Ya tienes cuenta? <Link to="/login">Inicia sesión</Link>.</p>
    </AuthScreen>
  )
}
