"""Reglas de autorización independientes de HTTP y de la base de datos."""

from datetime import date
from enum import StrEnum

MENSAJE_SUSPENSION = (
    "Suscripción suspendida o vencida. Contacta al administrador."
)


class Rol(StrEnum):
    USUARIO = "usuario"
    ADMINISTRADOR = "administrador"
    SUPERADMINISTRADOR = "superadministrador"


class Permiso(StrEnum):
    CONSULTAR = "consultar"
    OPERAR = "operar"
    ADMINISTRAR = "administrar"
    GESTIONAR_USUARIOS = "gestionar_usuarios"


PERMISOS = {
    Rol.USUARIO: {Permiso.CONSULTAR, Permiso.OPERAR},
    Rol.ADMINISTRADOR: {
        Permiso.CONSULTAR, Permiso.OPERAR, Permiso.ADMINISTRAR,
        Permiso.GESTIONAR_USUARIOS,
    },
    Rol.SUPERADMINISTRADOR: set(Permiso),
}


def puede(rol: str, permiso: Permiso) -> bool:
    try:
        return permiso in PERMISOS[Rol(rol)]
    except (ValueError, KeyError):
        return False


def suscripcion_habilitada(
    estado_suscripcion: str | None,
    suscripcion_vence_el: date | None,
    hoy: date | None = None,
) -> bool:
    """Un negocio opera si su suscripción no está suspendida ni vencida."""
    if estado_suscripcion == "suspendido":
        return False
    referencia = hoy or date.today()
    return not (
        suscripcion_vence_el is not None
        and suscripcion_vence_el < referencia
    )
