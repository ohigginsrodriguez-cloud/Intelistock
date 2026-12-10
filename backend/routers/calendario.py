"""Horario semanal, calendario efectivo, excepciones y calidad de datos."""

from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from database import get_db
from models.schemas import (
    DiaEfectivoOut,
    HorarioSemanalEstadoOut,
    HorarioSemanalIn,
    HorarioSemanalOut,
)
from security.dependencies import (
    Identidad,
    exigir_permiso,
    identidad_actual,
    identidad_con_csrf,
)
from security.permissions import Permiso, hoy_negocio
from service import calendario_service
from service.calendario_service import (
    ExcepcionNoEncontradaError,
    NegocioNoEncontradoError,
    RangoInvalidoError,
    VigenciaPasadaError,
)
from service.tablero_service import tablero_negocio

router = APIRouter(prefix="/negocios", tags=["calendario"])


def _validar(desde: date, hasta: date, maximo: int = calendario_service.RANGO_MAXIMO_DIAS):
    try:
        calendario_service.validar_rango(desde, hasta, maximo)
    except RangoInvalidoError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.get("/{negocio_id}/horario-semanal", response_model=HorarioSemanalEstadoOut)
def consultar_horario(
    negocio_id: int,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    hoy = hoy_negocio()
    versiones = calendario_service.listar_versiones(db, negocio_id)
    vigente = next((v for v in versiones if v.vigente_desde <= hoy), None)
    return {
        "vigente": vigente,
        "programados": sorted(
            (v for v in versiones if v.vigente_desde > hoy),
            key=lambda v: v.vigente_desde,
        ),
        "anteriores": [
            v for v in versiones if v.vigente_desde <= hoy and v is not vigente
        ],
    }


@router.put("/{negocio_id}/horario-semanal", response_model=HorarioSemanalOut)
def guardar_horario(
    negocio_id: int,
    datos: HorarioSemanalIn,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    try:
        return calendario_service.guardar_horario(
            db, negocio_id, datos.vigente_desde,
            [dia.model_dump(mode="json") for dia in datos.dias],
            identidad.usuario.usuario_id,
        )
    except VigenciaPasadaError as exc:
        raise HTTPException(
            422,
            "El horario solo puede entrar en vigor desde hoy. Para corregir días "
            "pasados registra excepciones.",
        ) from exc
    except NegocioNoEncontradoError as exc:
        raise HTTPException(404, "Negocio no encontrado") from exc


@router.get(
    "/{negocio_id}/calendario-efectivo", response_model=list[DiaEfectivoOut]
)
def calendario_efectivo(
    negocio_id: int,
    desde: date,
    hasta: date,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    _validar(desde, hasta)
    return [
        dia.como_dict()
        for dia in calendario_service.resolver_calendario(db, negocio_id, desde, hasta)
    ]


@router.delete("/{negocio_id}/calendario-operativo/{fecha}", status_code=204)
def eliminar_excepcion(
    negocio_id: int,
    fecha: date,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    try:
        calendario_service.eliminar_excepcion(
            db, negocio_id, fecha, identidad.usuario.usuario_id
        )
    except ExcepcionNoEncontradaError as exc:
        raise HTTPException(404, "No hay una excepción registrada para esa fecha") from exc


@router.get("/{negocio_id}/calendario-operativo/redundantes")
def contar_excepciones_redundantes(
    negocio_id: int,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    """Fechas futuras registradas que no cambian nada respecto al horario."""
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    return {"total": len(calendario_service.excepciones_redundantes(db, negocio_id))}


@router.post("/{negocio_id}/calendario-operativo/simplificar")
def simplificar_excepciones(
    negocio_id: int,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    eliminadas = calendario_service.simplificar_excepciones(
        db, negocio_id, identidad.usuario.usuario_id
    )
    return {"eliminadas": eliminadas}


@router.get("/{negocio_id}/calidad-datos")
def calidad_datos(
    negocio_id: int,
    desde: date | None = Query(default=None),
    hasta: date | None = Query(default=None),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    """Clasifica días para explicar qué información sirve para predecir."""
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    hasta = hasta or hoy_negocio() - timedelta(days=1)
    desde = desde or hasta - timedelta(days=89)
    _validar(desde, hasta, 367)
    return calendario_service.clasificar_dias(db, negocio_id, desde, hasta)


@router.get("/{negocio_id}/tablero")
def tablero(
    negocio_id: int,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    return tablero_negocio(db, negocio_id)
