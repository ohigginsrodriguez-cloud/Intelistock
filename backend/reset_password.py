"""Restablece localmente la contraseña de una cuenta existente.

Uso (terminal interactiva):
  python reset_password.py --username admin

Uso no interactivo (operación/demo con variable de entorno):
  DEMO_PASSWORD=... python reset_password.py --username admin --password-env DEMO_PASSWORD
"""

import argparse
import os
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
    parser.add_argument(
        "--password-env",
        metavar="VARIABLE",
        help="Variable de entorno con la nueva contraseña (modo no interactivo)",
    )
    args = parser.parse_args()

    if args.password_env:
        password = os.environ.get(args.password_env, "")
        if not password:
            parser.error(f"La variable {args.password_env} no está definida")
        confirmacion = password
    else:
        if not sys.stdin.isatty():
            parser.error("Este comando necesita una terminal interactiva")
        password = getpass("Nueva contraseña (mínimo 12 caracteres): ")
        confirmacion = getpass("Repite la nueva contraseña: ")
    if SessionLocal is None:
        parser.error("Configura DATABASE_URL antes de continuar")

    username = args.username.strip().lower()
    if not username:
        parser.error("Indica un nombre de usuario")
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
