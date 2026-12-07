from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from database import get_db
from ml.src.schema import ResultadoPrediccion
from models.db_models import Producto, TrabajoEntrenamiento
from security.dependencies import (
    Identidad,
    exigir_permiso,
    identidad_actual,
    identidad_con_csrf,
)
from security.permissions import Permiso
from service.entrenamiento_service import estado_publico, solicitar_entrenamiento
from service.pipeline_service import (
    predecir_producto,
    validar_historico,
)
from service.pipeline_service import (
    predecir_todos as predecir_todos_service,
)

router = APIRouter(prefix="/ml", tags=["machine-learning"])


@router.get("/estado")
def estado_historico(
    negocio_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    """Revisa si el negocio ya tiene suficiente historial para entrenar."""
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    return validar_historico(negocio_id, db)


@router.post("/entrenar", status_code=202)
def reentrenar(
    negocio_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    trabajo = solicitar_entrenamiento(db, negocio_id, identidad.usuario.usuario_id)
    return estado_publico(trabajo)


@router.get("/trabajos")
def ultimo_entrenamiento(
    negocio_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    trabajo = db.query(TrabajoEntrenamiento).filter_by(
        negocio_id=negocio_id
    ).order_by(TrabajoEntrenamiento.trabajo_id.desc()).first()
    return estado_publico(trabajo) if trabajo else None


@router.get("/trabajos/{trabajo_id}")
def consultar_entrenamiento(
    trabajo_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    trabajo = db.get(TrabajoEntrenamiento, trabajo_id)
    if trabajo is None:
        raise HTTPException(404, "Trabajo no encontrado")
    exigir_permiso(db, identidad, trabajo.negocio_id, Permiso.ADMINISTRAR)
    return estado_publico(trabajo)


@router.post("/predecir", response_model=ResultadoPrediccion)
def predecir(
    negocio_id: int,
    producto_id: int,
    horizonte_dias: str = "15",
    unidad_horizonte: str = "calendario",
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    if not db.query(Producto.producto_id).filter_by(
        negocio_id=negocio_id, producto_id=producto_id
    ).first():
        raise HTTPException(404, "Producto no encontrado")
    if horizonte_dias not in ("15", "30"):
        raise HTTPException(400, "horizonte_dias solo acepta '15' o '30'")
    if unidad_horizonte not in ("calendario", "operativo"):
        raise HTTPException(
            400,
            "unidad_horizonte solo acepta 'calendario' u 'operativo'",
        )
    return predecir_producto(
        negocio_id,
        producto_id,
        horizonte_dias,
        unidad_horizonte,
        db,
    )


@router.post("/predecir-todos")
def predecir_todos(
    negocio_id: int,
    horizonte_dias: str = "15",
    unidad_horizonte: str = "calendario",
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    """Predice todos los productos activos del negocio en una sola carga."""
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    if horizonte_dias not in ("15", "30"):
        raise HTTPException(400, "horizonte_dias solo acepta '15' o '30'")
    if unidad_horizonte not in ("calendario", "operativo"):
        raise HTTPException(
            400,
            "unidad_horizonte solo acepta 'calendario' u 'operativo'",
        )
    return predecir_todos_service(
        negocio_id,
        horizonte_dias,
        unidad_horizonte,
        limit,
        db,
    )
