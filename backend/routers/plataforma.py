"""Consola de plataforma: independiente del contexto de negocio.

Todas las rutas exigen ``Usuario.es_admin_plataforma`` y ninguna requiere ni
concede membresía en un negocio.
"""

from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy.orm import Session

from database import get_db
from models.schemas import InvitacionCreate, SuscripcionUpdate
from security.dependencies import (
    Identidad,
    admin_plataforma,
    admin_plataforma_con_csrf,
)
from security.permissions import hoy_negocio
from service import negocio_service, plataforma_service
from service.invitaciones_service import HorasVigenciaInvalidaError, crear_invitacion
from service.provisioning_service import NombreNegocioInvalidoError

router = APIRouter(prefix="/plataforma", tags=["plataforma"])


@router.get("/resumen")
def resumen(
    db: Session = Depends(get_db), identidad: Identidad = Depends(admin_plataforma)
):
    return plataforma_service.resumen(db)


@router.get("/negocios")
def negocios(
    response: Response,
    q: str | None = Query(default=None, max_length=100),
    estado: Literal["activo", "suspendido", "vencido", "por_vencer"] | None = None,
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(admin_plataforma),
):
    filas, total = plataforma_service.listar_negocios(
        db, q=q, estado=estado, limit=limit, offset=offset
    )
    response.headers["X-Total-Count"] = str(total)
    return filas


@router.get("/negocios/{negocio_id}")
def negocio(
    negocio_id: int,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(admin_plataforma),
):
    try:
        return plataforma_service.detalle_negocio(
            db, negocio_id, identidad.usuario.usuario_id
        )
    except plataforma_service.NegocioNoEncontradoError as exc:
        raise HTTPException(404, "Negocio no encontrado") from exc


@router.patch("/negocios/{negocio_id}/suscripcion")
def actualizar_suscripcion(
    negocio_id: int,
    datos: SuscripcionUpdate,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(admin_plataforma_con_csrf),
):
    try:
        negocio_service.actualizar_suscripcion(
            db, negocio_id, datos, identidad.usuario.usuario_id
        )
    except negocio_service.NegocioNoEncontradoError as exc:
        raise HTTPException(404, "Negocio no encontrado") from exc
    negocio_actual = negocio_service.obtener_negocio(db, negocio_id)
    return plataforma_service.negocio_dict(negocio_actual, hoy_negocio())


@router.get("/invitaciones")
def invitaciones(
    response: Response,
    estado: Literal["pendiente", "usada", "expirada", "revocada"] | None = None,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(admin_plataforma),
):
    filas, total = plataforma_service.listar_invitaciones(db, estado, limit, offset)
    response.headers["X-Total-Count"] = str(total)
    return filas


@router.post("/invitaciones", status_code=201)
def crear(
    datos: InvitacionCreate,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(admin_plataforma_con_csrf),
):
    """El token en claro solo se devuelve en esta respuesta."""
    try:
        registro, token = crear_invitacion(
            db,
            creador_id=identidad.usuario.usuario_id,
            nombre_negocio_sugerido=datos.nombre_negocio_sugerido,
            horas_vigencia=datos.horas_vigencia,
        )
    except (HorasVigenciaInvalidaError, NombreNegocioInvalidoError) as exc:
        raise HTTPException(422, str(exc)) from exc
    return {
        "invitacion_id": registro.invitacion_id,
        "token": token,
        "expira_en": registro.expira_en,
    }


@router.post("/invitaciones/{invitacion_id}/revocar", status_code=204)
def revocar(
    invitacion_id: int,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(admin_plataforma_con_csrf),
):
    try:
        plataforma_service.revocar_invitacion(
            db, invitacion_id, identidad.usuario.usuario_id
        )
    except plataforma_service.InvitacionNoEncontradaError as exc:
        raise HTTPException(404, "Invitación no encontrada") from exc
    except plataforma_service.InvitacionNoRevocableError as exc:
        raise HTTPException(409, "Solo se pueden revocar invitaciones pendientes") from exc


@router.get("/trabajos")
def trabajos(
    response: Response,
    estado: Literal["pendiente", "ejecutando", "completado", "fallido"] | None = None,
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(admin_plataforma),
):
    filas, total = plataforma_service.listar_trabajos(db, estado, limit, offset)
    response.headers["X-Total-Count"] = str(total)
    return filas


@router.get("/auditoria")
def auditoria(
    response: Response,
    accion: str | None = Query(default=None, max_length=80),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(admin_plataforma),
):
    filas, total = plataforma_service.listar_auditoria(db, accion, limit, offset)
    response.headers["X-Total-Count"] = str(total)
    return filas
