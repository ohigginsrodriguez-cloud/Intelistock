"""Crea la primera cuenta sin contraseña predeterminada.

Uso (terminal interactiva):
  python bootstrap_admin.py --negocio-id 1
  python bootstrap_admin.py --nombre-negocio "Mi negocio"

Uso no interactivo (scripts de demo, requiere variables de entorno):
  DEMO_PASSWORD=... python bootstrap_admin.py --nombre-negocio "Demo" \
    --username demo --password-env DEMO_PASSWORD
"""

import argparse
import os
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
    parser.add_argument("--username", help="Usuario inicial (modo no interactivo)")
    parser.add_argument(
        "--password-env",
        metavar="VARIABLE",
        help="Nombre de la variable de entorno que contiene la contraseña",
    )
    args = parser.parse_args()

    no_interactivo = args.username is not None or args.password_env is not None
    if no_interactivo and (args.username is None or args.password_env is None):
        parser.error("--username y --password-env deben usarse juntos")
    if not no_interactivo and not sys.stdin.isatty():
        parser.error("Este comando necesita una terminal interactiva")
    if SessionLocal is None:
        parser.error("Configura DATABASE_URL antes de continuar")

    if no_interactivo:
        username = args.username.strip().lower()
        password = os.environ.get(args.password_env, "")
        confirmacion = password
        if not password:
            parser.error(f"La variable {args.password_env} no está definida")
    else:
        username = input("Nombre de usuario inicial: ").strip().lower()
        password = getpass("Contraseña (mínimo 12 caracteres): ")
        confirmacion = getpass("Repite la contraseña: ")
    if not re.fullmatch(r"[a-z0-9_.-]{3,80}", username):
        parser.error("Usa 3-80 letras, números, puntos, guiones o guiones bajos")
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
