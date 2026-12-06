"""Restablece localmente la contraseña de una cuenta existente.

Uso (terminal interactiva):
  python reset_password.py --username admin
"""

import argparse
import sys
from getpass import getpass
from hmac import compare_digest

from database import SessionLocal
from service.auth_service import (
    UsuarioNoEncontradoError,
    restablecer_password_administrativo,
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--username", required=True, help="Cuenta que se recuperará")
    args = parser.parse_args()

    if not sys.stdin.isatty():
        parser.error("Este comando necesita una terminal interactiva")
    if SessionLocal is None:
        parser.error("Configura DATABASE_URL antes de continuar")

    username = args.username.strip().lower()
    if not username:
        parser.error("Indica un nombre de usuario")

    password = getpass("Nueva contraseña (mínimo 12 caracteres): ")
    confirmacion = getpass("Repite la nueva contraseña: ")
    if not compare_digest(password, confirmacion):
        parser.error("Las contraseñas no coinciden")

    with SessionLocal() as db:
        try:
            restablecer_password_administrativo(db, username, password)
        except ValueError as exc:
            parser.error(str(exc))
        except UsuarioNoEncontradoError:
            parser.error("La cuenta indicada no existe")

    print("Contraseña restablecida y sesiones revocadas.")


if __name__ == "__main__":
    main()
