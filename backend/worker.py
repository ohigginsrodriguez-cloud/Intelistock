"""Worker único de entrenamiento para Compose; ejecutar `python worker.py`.

La cola persiste en PostgreSQL. Un trabajo con más de 30 minutos en ejecución
se considera abandonado y puede volver a encolarse al iniciar el proceso.
Los trabajos recientes no se roban entre réplicas.
"""

import logging
import signal
from datetime import timedelta
from threading import Event, Thread
from time import sleep
from uuid import uuid4

from sqlalchemy import or_, and_
from sqlalchemy.orm import Session

from core.clock import ahora_utc
from database import SessionLocal
from ml.src.contract import MODELS_DIR
from ml.src.preprocessing import puede_entrenar
from ml.src.train import entrenar_modelo as entrenar_artefactos
from models.db_models import TrabajoEntrenamiento
from service.artefactos_service import publicar_lote
from service.pipeline_service import construir_datos_entrenamiento

logger = logging.getLogger(__name__)


class HistorialInsuficienteError(Exception):
    """Motivo de validación seguro para mostrar a un administrador."""


LEASE_TIMEOUT = timedelta(minutes=30)
HEARTBEAT_INTERVAL = 10


def recuperar_interrumpidos(db: Session) -> None:
    # Un trabajo reciente puede seguir vivo en otro worker. Solo recuperar
    # trabajos cuyo lease temporal ya venció evita que una réplica los robe.
    limite = ahora_utc() - LEASE_TIMEOUT
    db.query(TrabajoEntrenamiento).filter(
        TrabajoEntrenamiento.estado == "ejecutando",
        or_(
            TrabajoEntrenamiento.ultimo_latido < limite,
            and_(
                TrabajoEntrenamiento.ultimo_latido.is_(None),
                TrabajoEntrenamiento.iniciado_en < limite,
            ),
        ),
    ).update(
        {
            "estado": "pendiente",
            "iniciado_en": None,
            "ultimo_latido": None,
            "lease_id": None,
        },
        synchronize_session=False,
    )
    db.commit()


def tomar_siguiente(db: Session, worker_id: str | None = None) -> int | None:
    trabajo = db.query(TrabajoEntrenamiento).filter_by(
        estado="pendiente"
    ).order_by(
        TrabajoEntrenamiento.solicitado_en, TrabajoEntrenamiento.trabajo_id
    ).with_for_update(skip_locked=True).first()
    if trabajo is None:
        db.rollback()
        return None
    trabajo.estado = "ejecutando"
    trabajo.iniciado_en = ahora_utc()
    trabajo.ultimo_latido = trabajo.iniciado_en
    trabajo.lease_id = worker_id
    trabajo_id = trabajo.trabajo_id
    db.commit()
    return trabajo_id


def _actualizar_latido(trabajo_id: int, worker_id: str, session_factory) -> None:
    with session_factory() as db:
        trabajo = db.query(TrabajoEntrenamiento).filter_by(
            trabajo_id=trabajo_id, estado="ejecutando", lease_id=worker_id
        ).first()
        if trabajo is not None:
            trabajo.ultimo_latido = ahora_utc()
            db.commit()


def procesar(
    trabajo_id: int, session_factory=SessionLocal, worker_id: str | None = None
) -> None:
    latido_detener = Event()
    latido = None
    if worker_id is not None:
        def mantener_lease():
            while not latido_detener.wait(HEARTBEAT_INTERVAL):
                try:
                    _actualizar_latido(trabajo_id, worker_id, session_factory)
                except Exception:
                    logger.exception("No se pudo actualizar lease del trabajo %s", trabajo_id)

        latido = Thread(target=mantener_lease, daemon=True)
        latido.start()
    try:
        with session_factory() as db:
            negocio_id = db.get(TrabajoEntrenamiento, trabajo_id).negocio_id
            datos = construir_datos_entrenamiento(negocio_id, db)
            # Liberar conexión/lectura transaccional antes de entrenar.
        validacion = puede_entrenar(datos)
        if not validacion["puede_entrenar"]:
            raise HistorialInsuficienteError(validacion["razon"])
        ejecucion_id = worker_id or uuid4().hex
        output_dir = MODELS_DIR / "runs" / f"{trabajo_id}-{ejecucion_id}"
        resumen = entrenar_artefactos(datos, output_dir=output_dir)
        # No exponer rutas del servidor al cliente.
        resultado = {
            "validacion": validacion,
            "resumen_entrenamiento": {
                producto_id: {k: v for k, v in detalle.items() if k != "path"}
                for producto_id, detalle in resumen.items()
            },
        }
        with session_factory() as db:
            trabajo = db.query(TrabajoEntrenamiento).filter_by(
                trabajo_id=trabajo_id
            ).with_for_update().first()
            if trabajo is None or trabajo.estado != "ejecutando":
                return
            if worker_id is not None and trabajo.lease_id != worker_id:
                return
            publicar_lote(db, trabajo, resumen)
            trabajo.estado = "completado"
            trabajo.resultado = resultado
            trabajo.lease_id = None
            trabajo.terminado_en = ahora_utc()
            db.commit()
    except Exception as exc:
        logger.exception("Falló el entrenamiento %s", trabajo_id)
        with session_factory() as db:
            trabajo = db.get(TrabajoEntrenamiento, trabajo_id)
            if trabajo is not None and (
                worker_id is None or trabajo.lease_id == worker_id
            ):
                trabajo.estado = "fallido"
                trabajo.error = str(exc)[:500] if isinstance(exc, HistorialInsuficienteError) else (
                    "No se pudo completar el entrenamiento"
                )
                trabajo.lease_id = None
                trabajo.terminado_en = ahora_utc()
                db.commit()
    finally:
        latido_detener.set()
        if latido is not None:
            latido.join(timeout=HEARTBEAT_INTERVAL)


def main():
    if SessionLocal is None:
        raise RuntimeError("DATABASE_URL es obligatoria para el worker")
    logging.basicConfig(level=logging.INFO)
    detener = False

    def solicitar_parada(signum, frame):
        nonlocal detener
        detener = True

    signal.signal(signal.SIGTERM, solicitar_parada)
    signal.signal(signal.SIGINT, solicitar_parada)
    with SessionLocal() as db:
        recuperar_interrumpidos(db)
    logger.info("Worker de entrenamiento iniciado")
    worker_id = uuid4().hex
    while not detener:
        try:
            with SessionLocal() as db:
                trabajo_id = tomar_siguiente(db, worker_id)
            if trabajo_id is None:
                sleep(2)
            else:
                procesar(trabajo_id, worker_id=worker_id)
        except Exception:
            logger.exception("No se pudo consultar la cola de entrenamiento")
            sleep(2)


if __name__ == "__main__":
    main()
