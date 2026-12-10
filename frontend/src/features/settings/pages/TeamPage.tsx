import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, UserPlus, X } from 'lucide-react'
import { ApiError } from '@/shared/api/client'
import { businessKeys } from '@/shared/api/keys'
import type { BusinessRole, Member } from '@/shared/api/types'
import { useSession } from '@/shared/context/auth'
import { useBusiness } from '@/shared/context/business'
import { Button } from '@/shared/components/ui/Button'
import { ConfirmDialog } from '@/shared/components/ui/ConfirmDialog'
import { Dialog } from '@/shared/components/ui/Dialog'
import { Badge } from '@/shared/components/ui/Display'
import { Field } from '@/shared/components/forms/Field'
import { PasswordInput } from '@/shared/components/forms/PasswordInput'
import { Alert, ErrorState, LoadingState } from '@/shared/components/feedback/States'
import { useToast } from '@/shared/context/toast'
import { formatDateTime } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { addExistingMember, changeRole, createMember, listAudit, listMembers, removeMember } from '../api'

const ROLES: Record<BusinessRole, string> = { usuario: 'Operador', administrador: 'Administrador' }

/** Matriz de permisos; refleja security/permissions.py (el backend decide). */
const PERMISSIONS: { label: string; usuario: boolean; administrador: boolean }[] = [
  { label: 'Ver inicio, inventario, ventas y predicciones', usuario: true, administrador: true },
  { label: 'Registrar ventas', usuario: true, administrador: true },
  { label: 'Crear y editar productos, entradas y ajustes', usuario: false, administrador: true },
  { label: 'Anular ventas', usuario: false, administrador: true },
  { label: 'Capturar e importar historial', usuario: false, administrador: true },
  { label: 'Actualizar predicciones', usuario: false, administrador: true },
  { label: 'Configurar el negocio, horario y equipo', usuario: false, administrador: true },
]

const AUDIT_LABELS: Record<string, string> = {
  crear_usuario: 'Creó una cuenta', agregar_membresia: 'Agregó a una persona', cambiar_rol: 'Cambió un perfil',
  retirar_membresia: 'Retiró a una persona', crear_producto: 'Registró un producto', editar_producto: 'Editó un producto',
  registrar_venta: 'Registró una venta', anular_venta: 'Anuló una venta', registrar_entrada_inventario: 'Registró una entrada',
  registrar_ajuste_inventario: 'Ajustó existencias', dar_baja_producto: 'Dio de baja un producto',
  registrar_venta_historica_manual: 'Capturó un ticket histórico', importar_ventas_historicas: 'Importó historial',
  guardar_horario_semanal: 'Guardó el horario', reemplazar_horario_semanal: 'Reemplazó un horario programado',
  registrar_calendario_operativo: 'Registró una excepción', actualizar_calendario_operativo: 'Cambió una excepción',
  eliminar_excepcion_calendario: 'Eliminó una excepción', confirmar_cobertura_historica: 'Confirmó días sin ventas',
  actualizar_negocio: 'Actualizó los datos del negocio', actualizar_suscripcion: 'Cambio de suscripción (plataforma)',
  consultar_negocio_plataforma: 'Consulta de soporte de la plataforma',
  aplicar_calendario_operativo_lote: 'Aplicó un horario a un rango de fechas',
}

function AddMemberDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { businessId } = useBusiness()
  const queryClient = useQueryClient()
  const toast = useToast()
  const [mode, setMode] = useState<'nueva' | 'existente'>('nueva')
  const [form, setForm] = useState({ username: '', password: '', rol: 'usuario' as BusinessRole })
  const [touched, setTouched] = useState(false)
  const username = form.username.trim().toLowerCase()
  const errors = {
    username: !/^[a-z0-9_.-]{3,80}$/.test(username) ? 'Usa de 3 a 80 letras minúsculas, números, punto, guion o guion bajo.' : null,
    password: mode === 'nueva' && form.password.length < 12 ? 'La contraseña inicial debe tener al menos 12 caracteres.' : null,
  }
  const mutation = useMutation({
    mutationFn: () => mode === 'nueva'
      ? createMember(businessId, { username, password: form.password, rol: form.rol })
      : addExistingMember(businessId, { username, rol: form.rol }),
    onSuccess: () => {
      toast.success('Persona agregada', mode === 'nueva' ? 'Compártele su usuario y contraseña inicial de forma segura.' : undefined)
      void queryClient.invalidateQueries({ queryKey: businessKeys.team(businessId) })
      setForm({ username: '', password: '', rol: 'usuario' })
      setTouched(false)
      onClose()
    },
  })
  const submit = (event?: FormEvent) => {
    event?.preventDefault()
    setTouched(true)
    if (!errors.username && !errors.password && !mutation.isPending) mutation.mutate()
  }
  return (
    <Dialog open={open} title="Agregar a una persona" onClose={onClose} busy={mutation.isPending}
      footer={<><Button onClick={onClose} disabled={mutation.isPending}>Cancelar</Button><Button variant="primary" loading={mutation.isPending} onClick={() => submit()}>Agregar</Button></>}>
      <div className="segmented" role="group" aria-label="Tipo de cuenta">
        <button type="button" aria-pressed={mode === 'nueva'} onClick={() => setMode('nueva')}>Cuenta nueva</button>
        <button type="button" aria-pressed={mode === 'existente'} onClick={() => setMode('existente')}>Ya tiene cuenta</button>
      </div>
      <form className="stack" onSubmit={submit} noValidate>
        <Field label="Usuario" required error={touched ? errors.username : null}
          hint={mode === 'existente' ? 'El usuario con el que ya entra a IntelliStock.' : undefined}>
          {(control) => <input {...control} className="input" autoComplete="off" autoCapitalize="none" value={form.username} onChange={(event) => setForm((value) => ({ ...value, username: event.target.value }))} />}
        </Field>
        {mode === 'nueva' && (
          <Field label="Contraseña inicial" required hint="Pídele que la cambie en Mi cuenta → Seguridad." error={touched ? errors.password : null}>
            {(control) => <PasswordInput {...control} autoComplete="new-password" value={form.password} onChange={(event) => setForm((value) => ({ ...value, password: event.target.value }))} />}
          </Field>
        )}
        <Field label="Perfil" required>
          {(control) => (
            <select {...control} className="select" value={form.rol} onChange={(event) => setForm((value) => ({ ...value, rol: event.target.value as BusinessRole }))}>
              <option value="usuario">Operador: consulta y registra ventas</option>
              <option value="administrador">Administrador: gestiona todo el negocio</option>
            </select>
          )}
        </Field>
        {mutation.error instanceof ApiError && <Alert tone="danger" live="assertive">{mutation.error.message}</Alert>}
      </form>
    </Dialog>
  )
}

export default function TeamPage() {
  useDocumentTitle('Equipo y permisos', 'Configuración')
  const session = useSession()
  const { businessId } = useBusiness()
  const queryClient = useQueryClient()
  const toast = useToast()
  const [adding, setAdding] = useState(false)
  const [removing, setRemoving] = useState<Member | null>(null)
  const members = useQuery({ queryKey: businessKeys.team(businessId), queryFn: ({ signal }) => listMembers(businessId, signal) })
  const audit = useQuery({ queryKey: [...businessKeys.team(businessId), 'actividad'], queryFn: ({ signal }) => listAudit(businessId, 20, signal) })
  const invalidate = () => void queryClient.invalidateQueries({ queryKey: businessKeys.team(businessId) })

  const roleMutation = useMutation({
    mutationFn: ({ userId, rol }: { userId: number; rol: BusinessRole }) => changeRole(businessId, userId, rol),
    onSuccess: () => { toast.success('Perfil actualizado'); invalidate() },
    onError: (error) => toast.error('No se pudo cambiar el perfil', error instanceof ApiError ? error.message : undefined),
  })
  const removeMutation = useMutation({
    mutationFn: (userId: number) => removeMember(businessId, userId),
    onSuccess: () => { toast.success('Acceso retirado'); setRemoving(null); invalidate() },
  })
  const admins = members.data?.filter((member) => member.rol === 'administrador').length ?? 0

  return (
    <>
      <section className="card" aria-labelledby="equipo-titulo">
        <div className="card-header">
          <h2 id="equipo-titulo">Personas con acceso</h2>
          <Button variant="primary" icon={<UserPlus aria-hidden="true" />} onClick={() => setAdding(true)}>Agregar persona</Button>
        </div>
        {members.isPending ? <LoadingState /> : members.isError ? <ErrorState error={members.error} onRetry={() => void members.refetch()} /> : (
          <div className="table-wrap">
            <table className="table">
              <thead><tr><th scope="col">Usuario</th><th scope="col">Perfil</th><th scope="col" className="actions"><span className="sr-only">Acciones</span></th></tr></thead>
              <tbody>
                {members.data.map((member) => {
                  const self = member.usuario_id === session.usuario.usuario_id
                  const lastAdmin = member.rol === 'administrador' && admins <= 1
                  return (
                    <tr key={member.usuario_id}>
                      <td><span className="cell-title">{member.username}</span>{self && <span className="cell-sub">Tu cuenta</span>}</td>
                      <td>
                        {self || lastAdmin ? (
                          <span className="row">{ROLES[member.rol]}{lastAdmin && <Badge>Único administrador</Badge>}</span>
                        ) : (
                          <select className="select input-sm" style={{ maxWidth: 200 }} aria-label={`Perfil de ${member.username}`}
                            value={member.rol} disabled={roleMutation.isPending}
                            onChange={(event) => roleMutation.mutate({ userId: member.usuario_id, rol: event.target.value as BusinessRole })}>
                            <option value="usuario">Operador</option>
                            <option value="administrador">Administrador</option>
                          </select>
                        )}
                      </td>
                      <td className="actions">
                        {!self && !lastAdmin && (
                          <Button size="sm" variant="danger-ghost" onClick={() => setRemoving(member)}>Retirar</Button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="card-footer text-sm text-muted">
          No puedes cambiar tu propio perfil, y el negocio siempre conserva al menos un administrador.
        </div>
      </section>

      <section className="card" aria-labelledby="permisos-titulo">
        <div className="card-header"><h2 id="permisos-titulo">Qué puede hacer cada perfil</h2></div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th scope="col">Acción</th><th scope="col">Operador</th><th scope="col">Administrador</th></tr></thead>
            <tbody>
              {PERMISSIONS.map((row) => (
                <tr key={row.label}>
                  <th scope="row" style={{ fontWeight: 400, background: 'none', fontSize: 'var(--text-base)', color: 'inherit' }}>{row.label}</th>
                  {(['usuario', 'administrador'] as const).map((role) => (
                    <td key={role}>
                      {row[role]
                        ? <span className="row" style={{ gap: 4 }}><Check aria-hidden="true" width={16} style={{ color: 'var(--color-success)' }} />Sí</span>
                        : <span className="row text-muted" style={{ gap: 4 }}><X aria-hidden="true" width={16} />No</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" aria-labelledby="actividad-titulo">
        <div className="card-header"><h2 id="actividad-titulo">Actividad reciente del negocio</h2></div>
        {audit.isError ? <ErrorState error={audit.error} /> : (
          <ul className="card-body stack-sm" style={{ margin: 0, listStyle: 'none' }}>
            {(audit.data ?? []).map((event) => (
              <li key={event.evento_id} className="row-between text-sm">
                <span>{AUDIT_LABELS[event.accion] ?? event.accion}</span>
                <span className="text-muted">{formatDateTime(event.fecha_hora)}</span>
              </li>
            ))}
            {audit.data?.length === 0 && <li className="text-sm text-muted">Sin actividad registrada.</li>}
          </ul>
        )}
      </section>

      <AddMemberDialog open={adding} onClose={() => setAdding(false)} />
      <ConfirmDialog
        open={removing !== null}
        title={`¿Retirar a ${removing?.username ?? ''}?`}
        description="Perderá el acceso a este negocio. Su cuenta y su historial se conservan."
        confirmLabel="Retirar acceso"
        tone="danger"
        busy={removeMutation.isPending}
        onConfirm={() => removing && removeMutation.mutate(removing.usuario_id)}
        onCancel={() => setRemoving(null)}
      >
        {removeMutation.error instanceof ApiError && <Alert tone="danger" live="assertive">{removeMutation.error.message}</Alert>}
      </ConfirmDialog>
    </>
  )
}
