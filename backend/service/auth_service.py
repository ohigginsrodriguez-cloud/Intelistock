"""Identidad y sesiones; no contiene reglas HTTP ni decisiones de interfaz."""

from datetime import datetime, timedelta, timezone
from hashlib import sha256
from secrets import token_urlsafe

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from sqlalchemy.orm import Session

from models.db_models import Membresia, Negocio, Sesion, Usuario

password_hasher = PasswordHasher()
SESSION_HOURS = 12


def ahora_utc() -> datetime:
    # El esquema utiliza TIMESTAMP sin zona; toda la aplicación escribe UTC.
    return datetime.now(timezone.utc).replace(tzinfo=None)


def hash_password(password: str) -> str:
    if len(password) < 12:
        raise ValueError("La contraseña debe tener al menos 12 caracteres")
    return password_hasher.hash(password)


def validar_credenciales(db: Session, username: str, password: str) -> Usuario | None:
    usuario = db.query(Usuario).filter(Usuario.username == username.strip().lower()).first()
    if not usuario or not usuario.activo:
        return None
    try:
        if not password_hasher.verify(usuario.password_hash, password):
            return None
    except VerificationError:
        return None
    return usuario


def abrir_sesion(db: Session, usuario: Usuario) -> tuple[str, Sesion]:
    token = token_urlsafe(32)
    sesion = Sesion(
        token_hash=sha256(token.encode()).hexdigest(),
        usuario_id=usuario.usuario_id,
        csrf_token=token_urlsafe(32),
        expira=ahora_utc() + timedelta(hours=SESSION_HOURS),
    )
    db.add(sesion)
    db.commit()
    return token, sesion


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
