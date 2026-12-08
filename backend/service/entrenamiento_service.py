"""Casos de uso de la cola de entrenamiento; la API no ejecuta modelos."""

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from core.clock import ahora_utc
from models.db_models import TrabajoEntrenamiento

ACTIVOS = ("pendiente", "ejecutando")


def solicitar_entrenamiento(
    db: Session, negocio_id: int, usuario_id: int
) -> TrabajoEntrenamiento:
    activo = db.query(TrabajoEntrenamiento).filter(
        TrabajoEntrenamiento.negocio_id == negocio_id,
        TrabajoEntrenamiento.estado.in_(ACTIVOS),
    ).first()
    if activo:
        return activo

    trabajo = TrabajoEntrenamiento(
        negocio_id=negocio_id, solicitado_por=usuario_id,
        estado="pendiente", solicitado_en=ahora_utc(),
    )
    try:
        db.add(trabajo)
        db.commit()
        db.refresh(trabajo)
        return trabajo
    except IntegrityError:
        # El índice parcial impide encolar el mismo negocio en paralelo.
        db.rollback()
        activo = db.query(TrabajoEntrenamiento).filter(
            TrabajoEntrenamiento.negocio_id == negocio_id,
            TrabajoEntrenamiento.estado.in_(ACTIVOS),
        ).first()
        if activo is None:
            raise
        return activo


def estado_publico(trabajo: TrabajoEntrenamiento) -> dict:
    return {
        "trabajo_id": trabajo.trabajo_id,
        "negocio_id": trabajo.negocio_id,
        "estado": trabajo.estado,
        "solicitado_en": trabajo.solicitado_en,
        "iniciado_en": trabajo.iniciado_en,
        "terminado_en": trabajo.terminado_en,
        "resultado": trabajo.resultado,
        "error": trabajo.error,
    }


def ultimo_trabajo(db: Session, negocio_id: int) -> TrabajoEntrenamiento | None:
    return (
        db.query(TrabajoEntrenamiento)
        .filter_by(negocio_id=negocio_id)
        .order_by(TrabajoEntrenamiento.trabajo_id.desc())
        .first()
    )


def obtener_trabajo(db: Session, trabajo_id: int) -> TrabajoEntrenamiento | None:
    return db.get(TrabajoEntrenamiento, trabajo_id)
