from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy.orm import Session
from sqlalchemy.exc import OperationalError
from database import get_db
from models.db_models import Venta
from models.schemas import VentaCreate, VentaHistoricaCreate, VentaOut, VentaResumenOut
from service.ventas_service import (
    ProductoNoDisponibleError, SolicitudIdempotenteDistintaError,
    VentaConMovimientosError,
)
from service.ventas_service import eliminar_venta as eliminar_venta_con_detalles
from service.ventas_service import registrar_venta as registrar_venta_con_stock
from service.ventas_service import registrar_venta_historica
from security.dependencies import Identidad, exigir_permiso, identidad_actual, identidad_con_csrf
from security.permissions import Permiso

router = APIRouter(prefix="/ventas", tags=["ventas"])


@router.post("/", status_code=201)
def crear_venta(
    datos: VentaCreate, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
    idempotency_key: UUID | None = Header(None, alias="Idempotency-Key"),
):
    exigir_permiso(db, identidad, datos.negocio_id, Permiso.OPERAR)
    if idempotency_key is None:
        raise HTTPException(428, "Envía una clave Idempotency-Key nueva por venta")
    try:
        return registrar_venta_con_stock(
            datos, db, str(idempotency_key),
            usuario_id=identidad.usuario.usuario_id,
        )
    except ProductoNoDisponibleError as exc:
        raise HTTPException(409, str(exc))
    except SolicitudIdempotenteDistintaError:
        raise HTTPException(409, "La clave ya se utilizó para otra venta")


@router.get("/", response_model=list[VentaResumenOut])
def listar_ventas(
    negocio_id: int,
    limit: int = Query(100, ge=1, le=100),
    offset: int = Query(0, ge=0),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    try:
        return db.query(Venta).filter(
            Venta.negocio_id == negocio_id
        ).order_by(Venta.venta_id.desc()).offset(offset).limit(limit).all()
    except OperationalError:
        raise HTTPException(503, "Base de datos no disponible")


@router.post("/historicas", status_code=201)
def crear_venta_historica(
    datos: VentaHistoricaCreate, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
    idempotency_key: UUID | None = Header(None, alias="Idempotency-Key"),
):
    exigir_permiso(db, identidad, datos.negocio_id, Permiso.ADMINISTRAR)
    if idempotency_key is None:
        raise HTTPException(428, "Envía una clave Idempotency-Key nueva por ticket")
    try:
        return registrar_venta_historica(
            datos, db, str(idempotency_key),
            usuario_id=identidad.usuario.usuario_id,
        )
    except ProductoNoDisponibleError as exc:
        raise HTTPException(409, str(exc))
    except SolicitudIdempotenteDistintaError:
        raise HTTPException(409, "La clave ya se utilizó para otro ticket")


@router.get("/{venta_id}", response_model=VentaOut)
def obtener_venta(
    venta_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    try:
        venta = db.query(Venta).filter(Venta.venta_id == venta_id).first()
        if not venta:
            raise HTTPException(status_code=404, detail="Venta no encontrada")
        exigir_permiso(db, identidad, venta.negocio_id, Permiso.CONSULTAR)
        return venta
    except OperationalError:
        raise HTTPException(503, "Base de datos no disponible")


@router.delete("/{venta_id}")
def eliminar_venta(
    venta_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    try:
        venta = db.get(Venta, venta_id)
        if not venta:
            raise HTTPException(404, "Venta no encontrada")
        exigir_permiso(db, identidad, venta.negocio_id, Permiso.ADMINISTRAR)
        if not eliminar_venta_con_detalles(venta_id, db):
            raise HTTPException(status_code=404, detail="Venta no encontrada")
        return {"mensaje": "Venta eliminada"}
    except VentaConMovimientosError:
        raise HTTPException(409, "La venta tiene movimientos de inventario asociados")
    except OperationalError:
        raise HTTPException(503, "Base de datos no disponible")
