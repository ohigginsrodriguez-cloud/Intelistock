"""Alta transaccional de la primera cuenta, independiente del CLI."""

from sqlalchemy import text
from sqlalchemy.orm import Session

from models.db_models import Membresia, Negocio, Usuario
from security.permissions import Rol


class BootstrapNoDisponibleError(Exception):
    pass


class NegocioInicialNoEncontradoError(Exception):
    pass


def registrar_primera_cuenta(
    db: Session, username: str, password_hash: str,
    negocio_id: int | None = None, nombre_negocio: str | None = None,
) -> int:
    if (negocio_id is None) == (nombre_negocio is None):
        raise ValueError("Indica exactamente un negocio inicial")
    try:
        # Bloquea también el caso de tabla vacía: SELECT ... FOR UPDATE no bloquea filas
        # inexistentes. La segunda terminal esperará y verá la cuenta ya creada.
        if db.get_bind().dialect.name == "postgresql":
            db.execute(text("LOCK TABLE usuarios IN EXCLUSIVE MODE"))
        if db.query(Usuario.usuario_id).first():
            raise BootstrapNoDisponibleError

        if negocio_id is not None:
            negocio = db.get(Negocio, negocio_id)
            if negocio is None:
                raise NegocioInicialNoEncontradoError
        else:
            negocio = Negocio(nombre=nombre_negocio, estado="activo")
            db.add(negocio)
            db.flush()

        # La primera cuenta administra la plataforma y su negocio inicial.
        usuario = Usuario(
            username=username, password_hash=password_hash, activo=True,
            es_admin_plataforma=True,
        )
        db.add(usuario)
        db.flush()
        db.add(Membresia(
            usuario_id=usuario.usuario_id, negocio_id=negocio.negocio_id,
            rol=Rol.ADMINISTRADOR.value,
        ))
        db.commit()
        return negocio.negocio_id
    except Exception:
        db.rollback()
        raise
