"""Alta transaccional de negocios administrados, independiente del CLI."""

import re

from sqlalchemy import text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from models.db_models import Membresia, Negocio, Usuario
from security.permissions import Rol
from service.auditoria_service import registrar_evento
from service.auth_service import hash_password

USERNAME_PATTERN = re.compile(r"[a-z0-9_.-]{3,80}")


class NombreNegocioInvalidoError(ValueError):
    pass


class UsernameInvalidoError(ValueError):
    pass


class UsernameDuplicadoError(Exception):
    pass


def normalizar_nombre_negocio(nombre: str) -> str:
    nombre_normalizado = nombre.strip()
    if not nombre_normalizado or len(nombre_normalizado) > 150:
        raise NombreNegocioInvalidoError(
            "Indica un nombre de negocio de hasta 150 caracteres"
        )
    return nombre_normalizado


def normalizar_username(username: str) -> str:
    username_normalizado = username.strip().lower()
    if USERNAME_PATTERN.fullmatch(username_normalizado) is None:
        raise UsernameInvalidoError(
            "Usa 3-80 letras, números, puntos, guiones o guiones bajos"
        )
    return username_normalizado


def provisionar_negocio(
    db: Session,
    nombre_negocio: str,
    username_propietario: str,
    password: str,
) -> int:
    """Crea negocio, propietario y auditoría en una única transacción."""
    nombre = normalizar_nombre_negocio(nombre_negocio)
    username = normalizar_username(username_propietario)

    try:
        if db.query(Usuario.usuario_id).filter_by(username=username).first():
            raise UsernameDuplicadoError

        # Argon2 es deliberadamente costoso. Se calcula antes del bloqueo de tabla
        # para no prolongar la sección crítica de las altas concurrentes.
        password_hash = hash_password(password)

        # Serializa altas administradas en PostgreSQL para que un username
        # concurrente reciba el mismo error explícito que un duplicado existente.
        if db.get_bind().dialect.name == "postgresql":
            db.execute(text("LOCK TABLE usuarios IN SHARE ROW EXCLUSIVE MODE"))

        # Otra alta puede haberse confirmado mientras se calculaba el hash.
        if db.query(Usuario.usuario_id).filter_by(username=username).first():
            raise UsernameDuplicadoError

        negocio = Negocio(nombre=nombre, estado="activo")
        usuario = Usuario(
            username=username,
            password_hash=password_hash,
            activo=True,
        )
        db.add_all([negocio, usuario])
        db.flush()

        db.add(
            Membresia(
                usuario_id=usuario.usuario_id,
                negocio_id=negocio.negocio_id,
                rol=Rol.SUPERADMINISTRADOR.value,
            )
        )
        registrar_evento(
            db,
            usuario_id=None,
            negocio_id=negocio.negocio_id,
            accion="provisionar_negocio",
            recurso="negocio",
            recurso_id=negocio.negocio_id,
            detalle={"rol": Rol.SUPERADMINISTRADOR.value},
        )
        db.commit()
        return negocio.negocio_id
    except IntegrityError as exc:
        db.rollback()
        username_ya_existe = (
            db.query(Usuario.usuario_id).filter_by(username=username).first() is not None
        )
        db.rollback()
        if username_ya_existe:
            raise UsernameDuplicadoError from exc
        raise
    except Exception:
        db.rollback()
        raise
