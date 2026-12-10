import { Link } from 'react-router'
import { Building2 } from 'lucide-react'
import { useSession } from '@/shared/context/auth'
import { Badge, PageHeader } from '@/shared/components/ui/Display'
import { ButtonLink } from '@/shared/components/ui/Button'
import { EmptyState } from '@/shared/components/feedback/States'
import { formatDate, todayISO } from '@/shared/lib/format'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'

export default function MyBusinessesPage() {
  useDocumentTitle('Mis negocios')
  const session = useSession()
  const today = todayISO()
  return (
    <>
      <PageHeader title="Mis negocios" description="Negocios a los que tienes acceso y tu perfil en cada uno." />
      <section className="card">
        {session.negocios.length === 0 ? (
          <EmptyState title="Aún no tienes negocios asignados" icon={<Building2 aria-hidden="true" />}
            action={session.es_admin_plataforma ? <ButtonLink to="/admin" variant="primary">Ir a la consola</ButtonLink> : undefined}>
            Pide a quien administra tu negocio que te agregue a su equipo. Mientras tanto puedes gestionar tu cuenta.
          </EmptyState>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr><th scope="col">Negocio</th><th scope="col">Perfil</th><th scope="col">Acceso</th><th scope="col"><span className="sr-only">Acciones</span></th></tr>
              </thead>
              <tbody>
                {session.negocios.map((negocio) => {
                  const vencido = Boolean(negocio.suscripcion_vence_el && negocio.suscripcion_vence_el < today)
                  const suspendido = negocio.estado_suscripcion === 'suspendido'
                  return (
                    <tr key={negocio.negocio_id}>
                      <td><Link className="cell-title" to={`/app/${negocio.negocio_id}`}>{negocio.nombre}</Link></td>
                      <td>{negocio.rol === 'administrador' ? 'Administrador' : 'Operador'}</td>
                      <td>
                        {suspendido ? <Badge tone="danger">Suspendido</Badge>
                          : vencido ? <Badge tone="warning">Vencido el {formatDate(negocio.suscripcion_vence_el)}</Badge>
                            : <Badge tone="success">Activo</Badge>}
                      </td>
                      <td className="actions"><ButtonLink size="sm" to={`/app/${negocio.negocio_id}`}>Abrir</ButtonLink></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  )
}
