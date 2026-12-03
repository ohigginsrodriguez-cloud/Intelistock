"""Crea o elimina un negocio aislado para las pruebas de carga.

Preparar:
  DATABASE_URL='...' python scripts/load_test_fixture.py prepare \
    --confirm --password 'contraseña-de-prueba'

Limpiar:
  DATABASE_URL='...' python scripts/load_test_fixture.py cleanup \
    --confirm --negocio-id 123 --username load_test_abc

Nunca se ejecuta una operación sin ``--confirm``. La limpieza solo acepta
negocios cuyo nombre empieza por ``LOAD_TEST_`` y rechaza negocios con ventas.
"""

from __future__ import annotations

import argparse
import json
from pathlib import Path
import re
import sys
from uuid import uuid4

from sqlalchemy import func, text

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from database import SessionLocal  # noqa: E402
from models.db_models import (  # noqa: E402
    EventoAuditoria, IntentosLogin, InventarioMovimiento, Membresia, Negocio, Producto,
    Sesion, Usuario, Venta, VentaDetalle,
)
from security.permissions import Rol  # noqa: E402
from service.auth_service import hash_password  # noqa: E402


PREFIJO = "LOAD_TEST_"


def preparar(args):
    if not args.confirm:
        raise SystemExit("Añade --confirm para crear datos de carga")
    if SessionLocal is None:
        raise SystemExit("DATABASE_URL es obligatoria")
    if not re.fullmatch(r"[a-z0-9_.-]{3,80}", args.username):
        raise SystemExit("username inválido")
    nombre = f"{PREFIJO}{uuid4().hex[:12]}"
    with SessionLocal() as db:
        siguiente_negocio = (db.query(func.max(Negocio.negocio_id)).scalar() or 0) + 1
        siguiente_usuario = (db.query(func.max(Usuario.usuario_id)).scalar() or 0) + 1
        siguiente_producto = (db.query(func.max(Producto.producto_id)).scalar() or 0) + 1
        usuario = Usuario(
            usuario_id=siguiente_usuario,
            username=args.username,
            password_hash=hash_password(args.password),
            activo=True,
        )
        negocio = Negocio(
            negocio_id=siguiente_negocio, nombre=nombre, estado="activo"
        )
        db.add_all([usuario, negocio])
        db.flush()
        db.add(Membresia(
            usuario_id=usuario.usuario_id,
            negocio_id=negocio.negocio_id,
            rol=Rol.ADMINISTRADOR.value,
        ))
        productos = [
            Producto(
                producto_id=siguiente_producto + indice - 1,
                negocio_id=negocio.negocio_id,
                nombre=f"{PREFIJO}Producto_{indice}",
                precio_unitario="10.00",
                stock_actual=args.stock,
            )
            for indice in range(1, args.productos + 1)
        ]
        db.add_all(productos)
        db.commit()
        for tabla, columna in (
            ("negocios", "negocio_id"),
            ("usuarios", "usuario_id"),
            ("productos", "producto_id"),
        ):
            db.execute(text(
                f"SELECT setval(pg_get_serial_sequence('{tabla}', '{columna}'), "
                f"(SELECT MAX({columna}) FROM {tabla}))"
            ))
        db.commit()
        print(json.dumps({
            "negocio_id": negocio.negocio_id,
            "nombre_negocio": nombre,
            "username": usuario.username,
            "producto_ids": [producto.producto_id for producto in productos],
            "stock_por_producto": args.stock,
        }, indent=2))


def limpiar(args):
    if not args.confirm:
        raise SystemExit("Añade --confirm para eliminar datos de carga")
    if SessionLocal is None:
        raise SystemExit("DATABASE_URL es obligatoria")
    with SessionLocal() as db:
        negocio = db.get(Negocio, args.negocio_id)
        if negocio is None or not negocio.nombre.startswith(PREFIJO):
            raise SystemExit("El negocio no parece un fixture de carga")
        usuario = db.query(Usuario).filter_by(username=args.username).one_or_none()
        if usuario is None:
            raise SystemExit("La cuenta indicada no existe")
        membresias = db.query(Membresia).filter_by(usuario_id=usuario.usuario_id).all()
        if len(membresias) != 1 or membresias[0].negocio_id != negocio.negocio_id:
            raise SystemExit("La cuenta no pertenece exclusivamente a este fixture")
        ventas = db.query(Venta).filter_by(negocio_id=negocio.negocio_id).all()
        if ventas and not args.allow_sales:
            raise SystemExit("No se limpia un fixture que ya contiene ventas")
        if ventas:
            venta_ids = [venta.venta_id for venta in ventas]
            db.query(InventarioMovimiento).filter(
                InventarioMovimiento.referencia_venta_id.in_(venta_ids)
            ).delete(synchronize_session=False)
            db.query(VentaDetalle).filter(
                VentaDetalle.venta_id.in_(venta_ids)
            ).delete(synchronize_session=False)
            db.query(Venta).filter(Venta.venta_id.in_(venta_ids)).delete(
                synchronize_session=False
            )
        db.query(EventoAuditoria).filter_by(
            negocio_id=negocio.negocio_id
        ).delete(synchronize_session=False)
        db.query(EventoAuditoria).filter_by(
            usuario_id=usuario.usuario_id
        ).delete(synchronize_session=False)
        db.query(Sesion).filter_by(usuario_id=usuario.usuario_id).delete(
            synchronize_session=False
        )
        db.query(IntentosLogin).filter_by(usuario_id=usuario.usuario_id).delete(
            synchronize_session=False
        )
        db.query(Producto).filter_by(negocio_id=negocio.negocio_id).delete(
            synchronize_session=False
        )
        db.query(Membresia).filter_by(
            negocio_id=negocio.negocio_id, usuario_id=usuario.usuario_id
        ).delete(synchronize_session=False)
        db.delete(negocio)
        db.delete(usuario)
        db.commit()
        print(json.dumps({"eliminado": True, "negocio_id": args.negocio_id}))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    subparsers = parser.add_subparsers(dest="accion", required=True)

    preparar_parser = subparsers.add_parser("prepare")
    preparar_parser.add_argument("--confirm", action="store_true")
    preparar_parser.add_argument("--username", default=f"load_test_{uuid4().hex[:8]}")
    preparar_parser.add_argument("--password", required=True)
    preparar_parser.add_argument("--productos", type=int, default=2)
    preparar_parser.add_argument("--stock", type=int, default=10000)
    preparar_parser.set_defaults(func=preparar)

    limpiar_parser = subparsers.add_parser("cleanup")
    limpiar_parser.add_argument("--confirm", action="store_true")
    limpiar_parser.add_argument("--negocio-id", type=int, required=True)
    limpiar_parser.add_argument("--username", required=True)
    limpiar_parser.add_argument("--allow-sales", action="store_true")
    limpiar_parser.set_defaults(func=limpiar)

    args = parser.parse_args()
    if getattr(args, "productos", 1) < 1 or getattr(args, "stock", 1) < 1:
        parser.error("productos y stock deben ser positivos")
    args.func(args)


if __name__ == "__main__":
    main()
