import { useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useMutation } from '@tanstack/react-query'
import { ApiError } from '@/shared/api/client'
import { useAuth } from '@/shared/context/auth'
import { Button } from '@/shared/components/ui/Button'
import { Field } from '@/shared/components/forms/Field'
import { Alert } from '@/shared/components/feedback/States'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { AuthScreen } from '../components/AuthScreen'
import { PasswordInput } from '@/shared/components/forms/PasswordInput'
import { login } from '../api'

function safeRedirect(value: unknown): string {
  return typeof value === 'string' && value.startsWith('/') && !value.startsWith('//') ? value : '/'
}

export default function LoginPage() {
  useDocumentTitle('Iniciar sesión')
  const { signIn } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')

  const mutation = useMutation({
    mutationFn: () => login(username, password),
    onSuccess: (session) => {
      signIn(session)
      navigate(safeRedirect((location.state as { from?: string } | null)?.from), { replace: true })
    },
  })

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!mutation.isPending) mutation.mutate()
  }

  const error = mutation.error
  const message = error instanceof ApiError
    ? error.kind === 'unauthenticated' ? 'Usuario o contraseña incorrectos.' : error.message
    : null

  return (
    <AuthScreen>
      <header>
        <h1>Iniciar sesión</h1>
        <p>Entra con la cuenta que te asignaron.</p>
      </header>
      <form className="stack" onSubmit={submit} noValidate>
        <Field label="Usuario" required>
          {(control) => (
            <input {...control} className="input" autoComplete="username" autoCapitalize="none"
              value={username} onChange={(event) => setUsername(event.target.value)} />
          )}
        </Field>
        <Field label="Contraseña" required>
          {(control) => (
            <PasswordInput {...control} autoComplete="current-password"
              value={password} onChange={(event) => setPassword(event.target.value)} />
          )}
        </Field>
        {message && <Alert tone="danger" live="assertive">{message}</Alert>}
        <Button type="submit" variant="primary" size="lg" block loading={mutation.isPending}
          disabled={!username.trim() || !password}>
          {mutation.isPending ? 'Verificando…' : 'Entrar'}
        </Button>
      </form>
      <p className="text-sm text-secondary">
        ¿Recibiste una invitación? <Link to="/activar">Activa tu cuenta</Link>.
        Si olvidaste tu contraseña, pide a la administración que la restablezca.
      </p>
    </AuthScreen>
  )
}
