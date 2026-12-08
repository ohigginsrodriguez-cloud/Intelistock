from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from database import get_db
from models.schemas import (
    CalendarioOperativoOut,
    CalendarioOperativoUpsert,
    CoberturaHistoricaConfirmacion,
    CoberturaHistoricaOut,
    NegocioOut,
)
from security.dependencies import (
    Identidad,
    exigir_permiso,
    identidad_actual,
    identidad_con_csrf,
)
from security.permissions import Permiso
from service import negocio_service
from service.negocio_service import (
    FechaOperativaNoGuardadaError,
    NegocioNoEncontradoError,
)

router = APIRouter(prefix="/negocios", tags=["negocios"])


@router.get(
    "/{negocio_id}/cobertura-historica",
    response_model=list[CoberturaHistoricaOut],
)
def consultar_cobertura_historica(
    negocio_id: int,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    return negocio_service.listar_cobertura(db, negocio_id)


@router.post(
    "/{negocio_id}/cobertura-historica",
    response_model=CoberturaHistoricaOut,
    status_code=201,
)
def confirmar_cobertura_historica(
    negocio_id: int,
    datos: CoberturaHistoricaConfirmacion,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    try:
        return negocio_service.confirmar_cobertura(
            db, negocio_id, datos, identidad.usuario.usuario_id
        )
    except NegocioNoEncontradoError as exc:
        raise HTTPException(404, "Negocio no encontrado") from exc


@router.get(
    "/{negocio_id}/calendario-operativo",
    response_model=list[CalendarioOperativoOut],
)
def consultar_calendario_operativo(
    negocio_id: int,
    fecha_desde: date | None = Query(default=None),
    fecha_hasta: date | None = Query(default=None),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    if fecha_desde and fecha_hasta and fecha_desde > fecha_hasta:
        raise HTTPException(422, "fecha_desde no puede ser posterior a fecha_hasta")
    return negocio_service.listar_calendario(
        db, negocio_id, fecha_desde, fecha_hasta
    )


@router.put(
    "/{negocio_id}/calendario-operativo/{fecha}",
    response_model=CalendarioOperativoOut,
)
def guardar_fecha_operativa(
    negocio_id: int,
    fecha: date,
    datos: CalendarioOperativoUpsert,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    if datos.fecha != fecha:
        raise HTTPException(422, "La fecha de la ruta debe coincidir con la del cuerpo")
    try:
        return negocio_service.guardar_fecha_operativa(
            db, negocio_id, fecha, datos, identidad.usuario.usuario_id
        )
    except NegocioNoEncontradoError as exc:
        raise HTTPException(404, "Negocio no encontrado") from exc
    except FechaOperativaNoGuardadaError as exc:
        raise HTTPException(409, "No se pudo guardar la fecha operativa") from exc


@router.get("/{negocio_id}", response_model=NegocioOut)
def obtener_negocio(
    negocio_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    negocio = negocio_service.obtener_negocio(db, negocio_id)
    if not negocio:
        raise HTTPException(404, "Negocio no encontrado")
    return negocio


@router.get("/{negocio_id}/resumen")
def resumen_negocio(
    negocio_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    """Datos reales para la pantalla 'Mi Negocio' (reemplaza al mock de Empresas)."""
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    resumen = negocio_service.resumen_negocio(db, negocio_id)
    if resumen is None:
        raise HTTPException(404, "Negocio no encontrado")
    return resumen
