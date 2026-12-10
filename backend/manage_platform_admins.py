"""Administra el privilegio global de plataforma desde el servidor.

Uso (requiere acceso local al servidor, no hay endpoint HTTP equivalente):

    python manage_platform_admins.py list
    python manage_platform_admins.py grant --username persona
    python manage_platform_admins.py revoke --username persona

Cada cambio queda en la bitácora. No se permite revocar al último
administrador de plataforma para no dejar la consola sin responsables.
"""

import argparse
import sys

from sqlalchemy.orm import Session

from database import SessionLocal
from models.db_models import Usuario
from service.auditoria_service import registrar_evento


class UltimoAdministradorError(Exception):
    pass


class CuentaNoEncontradaError(Exception):
    pass


def listar(db: Session) -> list[str]:
    return [
        usuario.username
        for usuario in db.query(Usuario)
        .filter(Usuario.es_admin_plataforma.is_(True))
        .order_by(Usuario.username)
        .all()
    ]


def cambiar(db: Session, username: str, conceder: bool) -> bool:
    """Devuelve True si hubo cambio. Bloquea filas para serializar cambios."""
    try:
        usuario = db.query(Usuario).filter(
            Usuario.username == username.strip().lower()
        ).with_for_update().one_or_none()
        if usuario is None:
            raise CuentaNoEncontradaError
        if bool(usuario.es_admin_plataforma) == conceder:
            db.rollback()
            return False
        if not conceder:
            restantes = db.query(Usuario.usuario_id).filter(
                Usuario.es_admin_plataforma.is_(True),
                Usuario.usuario_id != usuario.usuario_id,
            ).with_for_update().count()
            if restantes == 0:
                raise UltimoAdministradorError
        usuario.es_admin_plataforma = conceder
        registrar_evento(
            db,
            usuario_id=None,
            accion=(
                "conceder_admin_plataforma" if conceder
                else "revocar_admin_plataforma"
            ),
            recurso="usuario",
            recurso_id=usuario.usuario_id,
            detalle={"origen": "cli"},
        )
        db.commit()
        return True
    except Exception:
        db.rollback()
        raise


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    sub = parser.add_subparsers(dest="accion", required=True)
    sub.add_parser("list")
    for nombre in ("grant", "revoke"):
        comando = sub.add_parser(nombre)
        comando.add_argument("--username", required=True)
    args = parser.parse_args()
    if SessionLocal is None:
        sys.exit("DATABASE_URL no configurada")
    with SessionLocal() as db:
        if args.accion == "list":
            for username in listar(db):
                print(username)
            return
        try:
            cambio = cambiar(db, args.username, args.accion == "grant")
        except CuentaNoEncontradaError:
            sys.exit("Cuenta no encontrada")
        except UltimoAdministradorError:
            sys.exit("No se puede revocar al último administrador de plataforma")
        print("Cambio aplicado" if cambio else "Sin cambios")


if __name__ == "__main__":
    main()
