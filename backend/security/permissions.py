"""Reglas de autorización independientes de HTTP y de la base de datos."""

from enum import StrEnum


class Rol(StrEnum):
    USUARIO = "usuario"
    ADMINISTRADOR = "administrador"
    SUPERADMINISTRADOR = "superadministrador"


class Permiso(StrEnum):
    CONSULTAR = "consultar"
    OPERAR = "operar"
    ADMINISTRAR = "administrar"
    GESTIONAR_USUARIOS = "gestionar_usuarios"
    CONFIGURAR = "configurar"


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
