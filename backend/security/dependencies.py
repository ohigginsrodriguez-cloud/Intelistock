"""Adaptador HTTP: sesión, CSRF y autorización por membresía."""

from dataclasses import dataclass
from hashlib import sha256
from hmac import compare_digest

from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session

from core.clock import ahora_utc
from database import get_db
from models.db_models import Membresia, Negocio, Sesion, Usuario
from security.permissions import (
    MENSAJE_SUSPENSION,
    Permiso,
    Rol,
    puede,
    suscripcion_habilitada,
)

COOKIE_NAME = "intelistock_session"


@dataclass(frozen=True)
class Identidad:
    usuario: Usuario
    sesion: Sesion


def identidad_actual(request: Request, db: Session = Depends(get_db)) -> Identidad:
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        raise HTTPException(401, "Inicia sesión para continuar")
    sesion = db.get(Sesion, sha256(token.encode()).hexdigest())
    if sesion is None or sesion.expira <= ahora_utc():
        raise HTTPException(401, "Sesión no válida o caducada")
    usuario = db.get(Usuario, sesion.usuario_id)
    if usuario is None or not usuario.activo:
        raise HTTPException(401, "Sesión no válida o caducada")
    return Identidad(usuario, sesion)


def identidad_con_csrf(
    request: Request, identidad: Identidad = Depends(identidad_actual)
) -> Identidad:
    token = request.headers.get("X-CSRF-Token", "")
    if not token or not compare_digest(token, identidad.sesion.csrf_token):
        raise HTTPException(403, "Token CSRF no válido")
    return identidad


def exigir_permiso(
    db: Session, identidad: Identidad, negocio_id: int, permiso: Permiso
) -> None:
    membresia = db.query(Membresia).filter_by(
        usuario_id=identidad.usuario.usuario_id, negocio_id=negocio_id
    ).first()
    if membresia is None:
        # No revelar si un negocio ajeno existe.
        raise HTTPException(404, "Negocio no encontrado")
    negocio = db.get(Negocio, negocio_id)
    if negocio is None:
        raise HTTPException(404, "Negocio no encontrado")
    if not suscripcion_habilitada(
        negocio.estado_suscripcion, negocio.suscripcion_vence_el
    ):
        raise HTTPException(403, MENSAJE_SUSPENSION)
    if not puede(membresia.rol, permiso):
        raise HTTPException(403, "No tienes permiso para esta operación")


def exigir_superadministrador(
    db: Session, identidad: Identidad, mensaje: str | None = None
) -> None:
    membresia = db.query(Membresia.membresia_id).filter_by(
        usuario_id=identidad.usuario.usuario_id,
        rol=Rol.SUPERADMINISTRADOR.value,
    ).first()
    if membresia is None:
        raise HTTPException(
            403,
            mensaje
            or "Solo un superadministrador puede realizar esta operación",
        )
