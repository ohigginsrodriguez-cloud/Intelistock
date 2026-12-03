"""Crea la primera cuenta sin contraseña predeterminada.

Uso (terminal interactiva):
  python bootstrap_admin.py --negocio-id 1
  python bootstrap_admin.py --nombre-negocio "Mi negocio"
"""

import argparse
from getpass import getpass
from hmac import compare_digest
import re
import sys

from database import SessionLocal
from models.db_models import Membresia, Negocio, Usuario
from security.permissions import Rol
from service.auth_service import hash_password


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

    with SessionLocal() as db:
        if db.query(Usuario.usuario_id).first():
            parser.error("Ya hay cuentas; no se puede volver a ejecutar el bootstrap")
        if args.negocio_id is not None:
            negocio_obj = db.get(Negocio, args.negocio_id)
            if negocio_obj is None:
                parser.error("El negocio indicado no existe")
        else:
            nombre = args.nombre_negocio.strip()
            if not nombre or len(nombre) > 150:
                parser.error("Indica un nombre de negocio de hasta 150 caracteres")
            negocio_obj = Negocio(nombre=nombre, estado="activo")
            db.add(negocio_obj)
            db.flush()
        usuario = Usuario(username=username, password_hash=password_hash, activo=True)
        db.add(usuario)
        db.flush()
        db.add(Membresia(
            usuario_id=usuario.usuario_id, negocio_id=negocio_obj.negocio_id,
            rol=Rol.SUPERADMINISTRADOR.value,
        ))
        db.commit()
        print(f"Cuenta creada para el negocio {negocio_obj.negocio_id}.")


if __name__ == "__main__":
    main()
