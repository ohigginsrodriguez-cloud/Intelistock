"""Crea localmente un negocio y su cuenta propietaria.

Uso (terminal interactiva):
  python provision_business.py --nombre-negocio "Mi negocio" --username propietario
"""

import argparse
import sys
from getpass import getpass
from hmac import compare_digest

from sqlalchemy.exc import SQLAlchemyError

from database import SessionLocal
from service.provisioning_service import (
    NombreNegocioInvalidoError,
    UsernameDuplicadoError,
    UsernameInvalidoError,
    normalizar_nombre_negocio,
    normalizar_username,
    provisionar_negocio,
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--nombre-negocio", required=True)
    parser.add_argument("--username", required=True, help="Cuenta propietaria")
    args = parser.parse_args()

    if not sys.stdin.isatty():
        parser.error("Este comando necesita una terminal interactiva")
    if SessionLocal is None:
        parser.error("Configura DATABASE_URL antes de continuar")

    try:
        nombre = normalizar_nombre_negocio(args.nombre_negocio)
        username = normalizar_username(args.username)
    except (NombreNegocioInvalidoError, UsernameInvalidoError) as exc:
        parser.error(str(exc))

    password = getpass("Contraseña (mínimo 12 caracteres): ")
    confirmacion = getpass("Repite la contraseña: ")
    if not compare_digest(password, confirmacion):
        parser.error("Las contraseñas no coinciden")

    with SessionLocal() as db:
        try:
            negocio_id = provisionar_negocio(db, nombre, username, password)
        except UsernameDuplicadoError:
            parser.error(
                "El username ya existe; esta versión no asocia cuentas existentes"
            )
        except ValueError as exc:
            parser.error(str(exc))
        except SQLAlchemyError:
            parser.error(
                "No se pudo crear el negocio por un error de base de datos"
            )

    print(f"Negocio {negocio_id} y cuenta propietaria creados.")


if __name__ == "__main__":
    main()
