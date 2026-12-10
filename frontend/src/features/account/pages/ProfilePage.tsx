import { useSession } from '@/shared/context/auth'
import { Badge, PageHeader } from '@/shared/components/ui/Display'
import { useDocumentTitle } from '@/shared/hooks/useDocumentTitle'
import { plural } from '@/shared/lib/format'

export default function ProfilePage() {
  useDocumentTitle('Mi perfil')
  const session = useSession()
  const username = session.usuario.username
  return (
    <>
      <PageHeader title="Mi perfil" description="Datos de tu cuenta personal. Son los mismos en todos tus negocios." />
      <section className="card" aria-labelledby="perfil-datos">
        <div className="card-header"><h2 id="perfil-datos">Identidad</h2></div>
        <div className="card-body stack">
          <div className="row">
            <span className="avatar" aria-hidden="true" style={{ width: 48, height: 48, fontSize: 'var(--text-md)' }}>
              {username.slice(0, 2).toUpperCase()}
            </span>
            <div>
              <div style={{ fontWeight: 600, fontSize: 'var(--text-lg)' }}>{username}</div>
              <div className="text-sm text-muted">Nombre de usuario para iniciar sesión</div>
            </div>
          </div>
          <dl className="description-list">
            <div>
              <dt>Acceso a negocios</dt>
              <dd>{session.negocios.length ? plural(session.negocios.length, 'negocio') : 'Ninguno asignado'}</dd>
            </div>
            <div>
              <dt>Administración de plataforma</dt>
              <dd>{session.es_admin_plataforma ? <Badge tone="primary">Sí</Badge> : 'No'}</dd>
            </div>
          </dl>
          <p className="text-sm text-muted">
            El nombre de usuario no se puede cambiar desde la aplicación. Si necesitas corregirlo,
            solicítalo a la administración.
          </p>
        </div>
      </section>
    </>
  )
}
