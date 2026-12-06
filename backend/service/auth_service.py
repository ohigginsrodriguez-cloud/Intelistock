"""Identidad y sesiones; no contiene reglas HTTP ni decisiones de interfaz."""

from datetime import timedelta
from hashlib import sha256
from secrets import token_urlsafe

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from sqlalchemy.orm import Session

from core.clock import ahora_utc
from models.db_models import IntentosLogin, Membresia, Negocio, Sesion, Usuario
from service.auditoria_service import registrar_evento

password_hasher = PasswordHasher()
SESSION_HOURS = 12
MAX_FALLOS = 5
VENTANA_LOGIN = timedelta(minutes=15)


class AccesoTemporalmenteBloqueado(Exception):
    """La cuenta agotó sus intentos en la ventana actual."""


class PasswordActualIncorrecta(Exception):
    """La contraseña presentada no corresponde a la cuenta autenticada."""


class UsuarioNoEncontradoError(Exception):
    """La cuenta solicitada no existe."""


def hash_password(password: str) -> str:
    if not 12 <= len(password) <= 1024:
        raise ValueError("La contraseña debe tener entre 12 y 1024 caracteres")
    return password_hasher.hash(password)


def verificar_password(usuario: Usuario, password: str) -> bool:
    try:
        return password_hasher.verify(usuario.password_hash, password)
    except VerificationError:
        return False


def _validar_credenciales_en_transaccion(
    db: Session, username: str, password: str
) -> Usuario | None:
    usuario = db.query(Usuario).filter(
        Usuario.username == username.strip().lower()
    ).with_for_update().first()
    if not usuario or not usuario.activo:
        return None

    # Una fila por cuenta existente evita almacenar nombres/IP arbitrarios.
    intentos = db.query(IntentosLogin).filter_by(
        usuario_id=usuario.usuario_id
    ).with_for_update().one_or_none()
    if intentos is None:
        # El bloqueo de Usuario serializa también la creación de esta fila.
        intentos = IntentosLogin(
            usuario_id=usuario.usuario_id, fallos=0, inicio_ventana=ahora_utc()
        )
        db.add(intentos)
        db.flush()

    ahora = ahora_utc()
    if intentos.bloqueado_hasta and intentos.bloqueado_hasta > ahora:
        raise AccesoTemporalmenteBloqueado
    if ahora - intentos.inicio_ventana >= VENTANA_LOGIN:
        intentos.fallos = 0
        intentos.inicio_ventana = ahora
        intentos.bloqueado_hasta = None

    valido = verificar_password(usuario, password)
    if valido:
        intentos.fallos = 0
        intentos.bloqueado_hasta = None
        return usuario
    intentos.fallos += 1
    if intentos.fallos >= MAX_FALLOS:
        intentos.bloqueado_hasta = ahora + VENTANA_LOGIN
    return None


def validar_credenciales(db: Session, username: str, password: str) -> Usuario | None:
    try:
        usuario = _validar_credenciales_en_transaccion(db, username, password)
        db.commit()
        return usuario
    except Exception:
        db.rollback()
        raise


def cambiar_password(
    db: Session,
    usuario_id: int,
    sesion_actual: Sesion,
    password_actual: str,
    password_nueva: str,
) -> None:
    usuario = db.query(Usuario).filter_by(
        usuario_id=usuario_id
    ).populate_existing().with_for_update().one()
    if not verificar_password(usuario, password_actual):
        raise PasswordActualIncorrecta

    usuario.password_hash = hash_password(password_nueva)
    db.query(Sesion).filter(
        Sesion.usuario_id == usuario_id,
        Sesion.token_hash != sesion_actual.token_hash,
    ).delete(synchronize_session=False)
    registrar_evento(
        db,
        usuario_id=usuario_id,
        accion="cambiar_password",
        recurso="usuario",
        recurso_id=usuario_id,
    )
    db.commit()


def restablecer_password_administrativo(
    db: Session, username: str, password_nueva: str
) -> None:
    password_hash = hash_password(password_nueva)
    try:
        usuario = db.query(Usuario).filter(
            Usuario.username == username.strip().lower()
        ).with_for_update().one_or_none()
        if usuario is None:
            raise UsuarioNoEncontradoError

        usuario.password_hash = password_hash
        db.query(Sesion).filter(
            Sesion.usuario_id == usuario.usuario_id
        ).delete(synchronize_session=False)
        db.query(IntentosLogin).filter(
            IntentosLogin.usuario_id == usuario.usuario_id
        ).delete(synchronize_session=False)
        registrar_evento(
            db,
            usuario_id=None,
            accion="restablecer_password_administrativo",
            recurso="usuario",
            recurso_id=usuario.usuario_id,
        )
        db.commit()
    except Exception:
        db.rollback()
        raise


def abrir_sesion(db: Session, usuario: Usuario) -> tuple[str, Sesion]:
    token, sesion = _crear_sesion(db, usuario)
    db.commit()
    return token, sesion


def _crear_sesion(db: Session, usuario: Usuario) -> tuple[str, Sesion]:
    token = token_urlsafe(32)
    sesion = Sesion(
        token_hash=sha256(token.encode()).hexdigest(),
        usuario_id=usuario.usuario_id,
        csrf_token=token_urlsafe(32),
        expira=ahora_utc() + timedelta(hours=SESSION_HOURS),
    )
    db.add(sesion)
    return token, sesion


def iniciar_sesion(
    db: Session, username: str, password: str
) -> tuple[str, Sesion, Usuario] | None:
    try:
        usuario = _validar_credenciales_en_transaccion(db, username, password)
        if usuario is None:
            db.commit()
            return None
        token, sesion = _crear_sesion(db, usuario)
        registrar_evento(
            db,
            usuario_id=usuario.usuario_id,
            accion="inicio_sesion",
            recurso="sesion",
        )
        db.commit()
        return token, sesion, usuario
    except Exception:
        db.rollback()
        raise


def datos_sesion(db: Session, usuario: Usuario, sesion: Sesion) -> dict:
    membresias = db.query(Membresia, Negocio.nombre).join(
        Negocio, Negocio.negocio_id == Membresia.negocio_id
    ).filter(Membresia.usuario_id == usuario.usuario_id).order_by(
        Membresia.negocio_id
    ).all()
    return {
        "usuario": {"usuario_id": usuario.usuario_id, "username": usuario.username},
        "negocios": [
            {"negocio_id": m.negocio_id, "nombre": nombre, "rol": m.rol}
            for m, nombre in membresias
        ],
        "csrf_token": sesion.csrf_token,
    }
