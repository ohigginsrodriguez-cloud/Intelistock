"""Reglas de autorización independientes de HTTP y de la base de datos."""

from datetime import date, datetime
from enum import StrEnum
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

MENSAJE_SUSPENSION = (
    "Suscripción suspendida o vencida. Contacta al administrador."
)
ZONA_HORARIA_NEGOCIO = "America/Mexico_City"


class Rol(StrEnum):
    """Roles dentro de un negocio. El privilegio de plataforma es independiente
    (``Usuario.es_admin_plataforma``) y nunca se obtiene por membresía."""

    USUARIO = "usuario"
    ADMINISTRADOR = "administrador"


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
}


def puede(rol: str, permiso: Permiso) -> bool:
    try:
        return permiso in PERMISOS[Rol(rol)]
    except (ValueError, KeyError):
        return False


def hoy_negocio(
    zona_horaria: str = ZONA_HORARIA_NEGOCIO,
) -> date:
    """Fecha local del negocio, con respaldo al reloj del servidor."""
    try:
        return datetime.now(ZoneInfo(zona_horaria)).date()
    except (ZoneInfoNotFoundError, ValueError):
        return date.today()


def suscripcion_habilitada(
    estado_suscripcion: str | None,
    suscripcion_vence_el: date | None,
    hoy: date | None = None,
    zona_horaria: str = ZONA_HORARIA_NEGOCIO,
) -> bool:
    """Un negocio opera solo si su suscripción está activa y vigente.

    La vigencia se compara con la fecha local del negocio para no vencer
    anticipadamente por el desfase UTC.
    """
    if estado_suscripcion != "activo":
        return False
    if suscripcion_vence_el is None:
        return True
    referencia = hoy or hoy_negocio(zona_horaria)
    return not (suscripcion_vence_el < referencia)
