from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from database import get_db
from ml.src.schema import ResultadoPrediccion
from models.schemas import PrediccionCatalogoOut
from security.dependencies import (
    Identidad,
    exigir_permiso,
    identidad_actual,
    identidad_con_csrf,
)
from security.permissions import Permiso
from service import pipeline_service
from service.entrenamiento_service import (
    estado_publico,
    obtener_trabajo,
    solicitar_entrenamiento,
    ultimo_trabajo,
)
from service.producto_service import existe_producto_en_negocio

router = APIRouter(prefix="/ml", tags=["machine-learning"])


@router.get("/estado")
def estado_historico(
    negocio_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    """Revisa si el negocio ya tiene suficiente historial para entrenar."""
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    return pipeline_service.validar_historico(negocio_id, db)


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
    trabajo = ultimo_trabajo(db, negocio_id)
    return estado_publico(trabajo) if trabajo else None


@router.get("/trabajos/{trabajo_id}")
def consultar_entrenamiento(
    trabajo_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    trabajo = obtener_trabajo(db, trabajo_id)
    if trabajo is None:
        raise HTTPException(404, "Trabajo no encontrado")
    try:
        exigir_permiso(db, identidad, trabajo.negocio_id, Permiso.ADMINISTRAR)
    except HTTPException as exc:
        # Misma respuesta si no existe o es de un negocio sin membresía.
        if exc.status_code == 404:
            raise HTTPException(404, "Trabajo no encontrado") from exc
        raise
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
    if not existe_producto_en_negocio(db, negocio_id, producto_id):
        raise HTTPException(404, "Producto no encontrado")
    if horizonte_dias not in ("15", "30"):
        raise HTTPException(400, "horizonte_dias solo acepta '15' o '30'")
    if unidad_horizonte not in ("calendario", "operativo"):
        raise HTTPException(
            400,
            "unidad_horizonte solo acepta 'calendario' u 'operativo'",
        )
    return pipeline_service.predecir_producto(
        negocio_id,
        producto_id,
        horizonte_dias,
        unidad_horizonte,
        db,
    )


@router.post("/predecir-todos", response_model=PrediccionCatalogoOut)
def predecir_todos(
    negocio_id: int,
    horizonte_dias: Literal["15", "30"] = "15",
    unidad_horizonte: Literal["calendario", "operativo"] = "calendario",
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    """Predice todos los productos activos del negocio en una sola carga."""
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    return pipeline_service.predecir_todos(
        negocio_id,
        horizonte_dias,
        unidad_horizonte,
        limit,
        db,
    )
