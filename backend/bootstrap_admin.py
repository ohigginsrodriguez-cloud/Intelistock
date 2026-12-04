"""Crea la primera cuenta sin contraseña predeterminada.

Uso (terminal interactiva):
  python bootstrap_admin.py --negocio-id 1
  python bootstrap_admin.py --nombre-negocio "Mi negocio"
"""

import argparse
import re
import sys
from getpass import getpass
from hmac import compare_digest

from database import SessionLocal
from service.auth_service import hash_password
from service.bootstrap_service import (
    BootstrapNoDisponibleError,
    NegocioInicialNoEncontradoError,
    registrar_primera_cuenta,
)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    negocio = parser.add_mutually_exclusive_group(required=True)
    negocio.add_argument("--negocio-id", type=int, help="Asociar un negocio existente")
    negocio.add_argument("--nombre-negocio", help="Crear el primer negocio")
    args = parser.parse_args()

    if not sys.stdin.isatty():
        parser.error("Este comando necesita una terminal interactiva")
    if SessionLocal is None:
        parser.error("Configura DATABASE_URL antes de continuar")

    username = input("Nombre de usuario inicial: ").strip().lower()
    if not re.fullmatch(r"[a-z0-9_.-]{3,80}", username):
        parser.error("Usa 3-80 letras, números, puntos, guiones o guiones bajos")
    password = getpass("Contraseña (mínimo 12 caracteres): ")
    confirmacion = getpass("Repite la contraseña: ")
    if not compare_digest(password, confirmacion):
        parser.error("Las contraseñas no coinciden")
    try:
        password_hash = hash_password(password)
    except ValueError as exc:
        parser.error(str(exc))

    nombre = args.nombre_negocio.strip() if args.nombre_negocio is not None else None
    if nombre is not None and (not nombre or len(nombre) > 150):
        parser.error("Indica un nombre de negocio de hasta 150 caracteres")
    with SessionLocal() as db:
        try:
            negocio_id = registrar_primera_cuenta(
                db, username, password_hash, args.negocio_id, nombre
            )
        except BootstrapNoDisponibleError:
            parser.error("Ya hay cuentas; no se puede volver a ejecutar el bootstrap")
        except NegocioInicialNoEncontradoError:
            parser.error("El negocio indicado no existe")
        print(f"Cuenta creada para el negocio {negocio_id}.")


if __name__ == "__main__":
    main()
