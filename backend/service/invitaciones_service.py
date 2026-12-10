"""Invitaciones de un solo uso para crear una cuenta y su negocio.

Las reglas viven aquí, no en el router: generación del token, validación de
vigencia, consumo atómico y creación de la sesión inicial.
"""

from datetime import timedelta
from hashlib import sha256
from secrets import token_urlsafe

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from core.clock import ahora_utc
from models.db_models import (
    InvitacionRegistro,
    Membresia,
    Negocio,
    Sesion,
    Usuario,
)
from security.permissions import Rol
from service.auditoria_service import registrar_evento
from service.auth_service import crear_sesion, hash_password
from service.provisioning_service import (
    UsernameDuplicadoError,
    normalizar_nombre_negocio,
    normalizar_username,
)

HORAS_VIGENCIA_DEFAULT = 48
HORAS_VIGENCIA_MIN = 1
HORAS_VIGENCIA_MAX = 168


class InvitacionNoEncontradaError(Exception):
    """El token no corresponde a ninguna invitación."""


class InvitacionExpiradaError(Exception):
    """La invitación superó su fecha de vigencia."""


class InvitacionUsadaError(Exception):
    """La invitación ya fue consumida por otra activación."""


class InvitacionRevocadaError(Exception):
    """Un administrador de plataforma revocó la invitación."""


class HorasVigenciaInvalidaError(ValueError):
    """La vigencia solicitada está fuera del rango permitido."""


def _hash_token(token: str) -> str:
    return sha256(token.encode("utf-8")).hexdigest()


def crear_invitacion(
    db: Session,
    creador_id: int,
    nombre_negocio_sugerido: str | None = None,
    horas_vigencia: int = HORAS_VIGENCIA_DEFAULT,
) -> tuple[InvitacionRegistro, str]:
    """Genera una invitación y devuelve el registro y el token en claro."""
    if not HORAS_VIGENCIA_MIN <= horas_vigencia <= HORAS_VIGENCIA_MAX:
        raise HorasVigenciaInvalidaError(
            f"La vigencia debe estar entre {HORAS_VIGENCIA_MIN} y "
            f"{HORAS_VIGENCIA_MAX} horas"
        )

    nombre_sugerido = None
    if nombre_negocio_sugerido is not None:
        nombre_sugerido = normalizar_nombre_negocio(nombre_negocio_sugerido)

    token = token_urlsafe(32)
    ahora = ahora_utc()
    registro = InvitacionRegistro(
        token_hash=_hash_token(token),
        nombre_negocio_sugerido=nombre_sugerido,
        creado_por=creador_id,
        expira_en=ahora + timedelta(hours=horas_vigencia),
        creado_en=ahora,
    )
    try:
        db.add(registro)
        db.flush()
        registrar_evento(
            db,
            usuario_id=creador_id,
            accion="crear_invitacion_registro",
            recurso="invitacion_registro",
            recurso_id=registro.invitacion_id,
            detalle={"horas_vigencia": horas_vigencia},
        )
        db.commit()
    except Exception:
        db.rollback()
        raise
    return registro, token


def consultar_invitacion(db: Session, token: str) -> InvitacionRegistro:
    """Devuelve la invitación si sigue disponible o lanza un error de dominio."""
    registro = db.query(InvitacionRegistro).filter_by(
        token_hash=_hash_token(token)
    ).first()
    if registro is None:
        raise InvitacionNoEncontradaError
    _validar_disponible(registro, ahora_utc())
    return registro


def _validar_disponible(registro: InvitacionRegistro, ahora) -> None:
    if registro.revocada_en is not None:
        raise InvitacionRevocadaError
    if registro.usado_en is not None:
        raise InvitacionUsadaError
    if registro.expira_en <= ahora:
        raise InvitacionExpiradaError


def activar_invitacion(
    db: Session,
    token: str,
    nombre_negocio: str,
    username: str,
    password: str,
) -> tuple[str, Sesion, Usuario]:
    """Consume la invitación y crea negocio, administrador y sesión.

    Devuelve el token de sesión en claro, la sesión y el usuario creado.
    """
    nombre = normalizar_nombre_negocio(nombre_negocio)
    username_normalizado = normalizar_username(username)
    token_hash = _hash_token(token)

    try:
        # Comprobación previa sin bloqueo: evita calcular Argon2 si el token ya
        # no está disponible. La comprobación definitiva ocurre con el lock.
        previo = db.query(InvitacionRegistro).filter_by(
            token_hash=token_hash
        ).first()
        if previo is None:
            raise InvitacionNoEncontradaError
        _validar_disponible(previo, ahora_utc())

        # Argon2 es costoso: se calcula antes de bloquear la invitación.
        password_hash = hash_password(password)

        registro = db.query(InvitacionRegistro).filter_by(
            token_hash=token_hash
        ).with_for_update().one_or_none()
        if registro is None:
            raise InvitacionNoEncontradaError
        ahora = ahora_utc()
        _validar_disponible(registro, ahora)

        # Otra activación pudo crear el username mientras se calculaba el hash.
        if db.query(Usuario.usuario_id).filter_by(
            username=username_normalizado
        ).first():
            raise UsernameDuplicadoError

        negocio = Negocio(nombre=nombre, estado="activo")
        usuario = Usuario(
            username=username_normalizado,
            password_hash=password_hash,
            activo=True,
        )
        db.add_all([negocio, usuario])
        db.flush()
        db.add(Membresia(
            usuario_id=usuario.usuario_id,
            negocio_id=negocio.negocio_id,
            rol=Rol.ADMINISTRADOR.value,
        ))

        registro.usado_en = ahora
        registro.negocio_creado_id = negocio.negocio_id

        token_sesion, sesion = crear_sesion(db, usuario)
        registrar_evento(
            db,
            usuario_id=usuario.usuario_id,
            negocio_id=negocio.negocio_id,
            accion="activar_invitacion_registro",
            recurso="invitacion_registro",
            recurso_id=registro.invitacion_id,
            detalle={"rol": Rol.ADMINISTRADOR.value},
        )
        db.commit()
        return token_sesion, sesion, usuario
    except IntegrityError:
        db.rollback()
        if db.query(Usuario.usuario_id).filter_by(
            username=username_normalizado
        ).first():
            raise UsernameDuplicadoError
        raise
    except Exception:
        db.rollback()
        raise
