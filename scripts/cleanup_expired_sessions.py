"""Cuenta o elimina sesiones expiradas de PostgreSQL.

Por defecto solo informa cuántas sesiones encontraría. Para eliminar:
  DATABASE_URL='...' python scripts/cleanup_expired_sessions.py --confirm
"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))

from core.clock import ahora_utc  # noqa: E402
from database import SessionLocal  # noqa: E402
from models.db_models import Sesion  # noqa: E402


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--confirm", action="store_true")
    args = parser.parse_args()
    if SessionLocal is None:
        parser.error("DATABASE_URL es obligatoria")

    with SessionLocal() as db:
        expiradas = db.query(Sesion).filter(Sesion.expira <= ahora_utc()).all()
        if not args.confirm:
            print(f"Sesiones expiradas encontradas: {len(expiradas)} (simulación)")
            return
        for sesion in expiradas:
            db.delete(sesion)
        db.commit()
        print(f"Sesiones expiradas eliminadas: {len(expiradas)}")


if __name__ == "__main__":
    main()
