"""Prepara una base **vacía y desechable** para las pruebas E2E.

Uso (desde la raíz del repositorio):

    DATABASE_URL=... E2E_PASSWORD='12+ caracteres' python scripts/e2e_seed.py

Crea: `raiz` (administración de plataforma y administrador del negocio 1),
`duena` (administradora de dos negocios) y `cajero` (operador del negocio 1),
productos, historial demo, cobertura y horario semanal. Se niega a ejecutarse
si la base ya tiene cuentas: nunca usar contra datos reales.
"""

import os
import sys
from datetime import timedelta
from pathlib import Path

BACKEND = Path(__file__).resolve().parents[1] / "backend"
sys.path.insert(0, str(BACKEND))

from database import SessionLocal  # noqa: E402
from models.db_models import Membresia, Negocio, Producto, Usuario  # noqa: E402
from security.permissions import hoy_negocio  # noqa: E402
from service.auth_service import hash_password  # noqa: E402
from service.bootstrap_service import registrar_primera_cuenta  # noqa: E402

PRODUCTOS = [
    ("Café molido 250 g", "CAF-250", "68.50", 24),
    ("Azúcar estándar 1 kg", "AZU-1K", "32.00", 40),
    ("Leche entera 1 L", "LEC-1L", "27.90", 0),
    ("Galletas María", "GAL-MAR", "18.00", 15),
    ("Refresco cola 600 ml", "REF-600", "19.50", 60),
    ("Pan de caja", None, "45.00", 8),
]


def main() -> None:
    password = os.environ.get("E2E_PASSWORD", "")
    if len(password) < 12:
        sys.exit("Define E2E_PASSWORD con al menos 12 caracteres")
    if SessionLocal is None:
        sys.exit("DATABASE_URL no configurada")
    with SessionLocal() as db:
        if db.query(Usuario.usuario_id).first():
            sys.exit("La base ya tiene cuentas; este script solo opera sobre bases vacías")
        negocio_id = registrar_primera_cuenta(
            db, "raiz", hash_password(password), nombre_negocio="Abarrotes La Esquina"
        )
        segundo = Negocio(
            nombre="Papelería Central", estado="activo",
            suscripcion_vence_el=hoy_negocio() + timedelta(days=6),
        )
        duena = Usuario(username="duena", password_hash=hash_password(password), activo=True)
        cajero = Usuario(username="cajero", password_hash=hash_password(password), activo=True)
        db.add_all([segundo, duena, cajero])
        db.flush()
        db.add_all([
            Membresia(usuario_id=duena.usuario_id, negocio_id=negocio_id, rol="administrador"),
            Membresia(usuario_id=cajero.usuario_id, negocio_id=negocio_id, rol="usuario"),
            Membresia(usuario_id=duena.usuario_id, negocio_id=segundo.negocio_id, rol="administrador"),
        ])
        for nombre, sku, precio, stock in PRODUCTOS:
            db.add(Producto(
                negocio_id=negocio_id, nombre=nombre, sku=sku,
                precio_unitario=precio, stock_actual=stock,
            ))
        db.commit()

    import seed_demo  # crea historial, cobertura y horario semanal

    seed_demo.seed(negocio_id)
    print("Base E2E preparada")


if __name__ == "__main__":
    main()
