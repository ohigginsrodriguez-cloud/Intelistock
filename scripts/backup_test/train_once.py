"""Siembra datos y ejecuta entrenamientos reales en la base desechable."""
import subprocess
import sys

import worker
from database import SessionLocal
from models.db_models import ModeloArtefacto, Negocio
from service.entrenamiento_service import solicitar_entrenamiento

if "--seed" in sys.argv:
    subprocess.run([sys.executable, "/scripts/e2e_seed.py"], check=True)

with SessionLocal() as db:
    negocios = [n.negocio_id for n in db.query(Negocio).order_by(Negocio.negocio_id)]
for negocio_id in negocios:
    with SessionLocal() as db:
        try:
            solicitar_entrenamiento(db, negocio_id, 1)
            db.commit()
        except Exception as exc:  # negocio sin historial suficiente
            db.rollback()
            print(f"negocio {negocio_id}: sin entrenamiento ({type(exc).__name__})")
while True:
    with SessionLocal() as db:
        trabajo_id = worker.tomar_siguiente(db, "prueba-backup")
        db.commit()
    if trabajo_id is None:
        break
    worker.procesar(trabajo_id, SessionLocal, "prueba-backup")
with SessionLocal() as db:
    activos = db.query(ModeloArtefacto).filter_by(activo=True).count()
    print(f"artefactos_activos={activos} total={db.query(ModeloArtefacto).count()}")
