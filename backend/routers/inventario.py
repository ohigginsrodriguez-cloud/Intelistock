from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response
from sqlalchemy.orm import Session

from database import get_db
from models.schemas import (
    AjusteInventarioCreate,
    EntradaInventarioCreate,
    InventarioMovimientoOut,
    OperacionInventarioOut,
)
from security.dependencies import (
    Identidad,
    exigir_permiso,
    identidad_actual,
    identidad_con_csrf,
)
from security.permissions import Permiso
from service.inventario_service import (
    ProductoInactivoError,
    ProductoInventarioNoEncontradoError,
    SaldoSinCambiosError,
    SolicitudInventarioDistintaError,
    listar_movimientos,
    listar_movimientos_negocio,
    registrar_ajuste,
    registrar_entrada,
)
from service.producto_service import negocio_visible_por_producto

router = APIRouter(prefix="/productos/{producto_id}/inventario", tags=["inventario"])


def _negocio_visible(db: Session, identidad: Identidad, producto_id: int) -> int:
    negocio_id = negocio_visible_por_producto(
        db, identidad.usuario.usuario_id, producto_id
    )
    if negocio_id is None:
        raise HTTPException(404, "Producto no encontrado")
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    return negocio_id


def _resolver_error(exc: Exception) -> None:
    if isinstance(exc, ProductoInventarioNoEncontradoError):
        raise HTTPException(404, "Producto no encontrado")
    if isinstance(exc, ProductoInactivoError):
        raise HTTPException(409, "El producto está inactivo")
    if isinstance(exc, SaldoSinCambiosError):
        raise HTTPException(409, "El saldo objetivo coincide con el saldo actual")
    if isinstance(exc, SolicitudInventarioDistintaError):
        raise HTTPException(409, "La clave ya se utilizó para otra operación")
    raise exc


@router.post("/entradas", response_model=OperacionInventarioOut, status_code=201)
def crear_entrada(
    producto_id: int,
    datos: EntradaInventarioCreate,
    response: Response,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
    idempotency_key: UUID | None = Header(None, alias="Idempotency-Key"),
):
    negocio_id = _negocio_visible(db, identidad, producto_id)
    if idempotency_key is None:
        raise HTTPException(428, "Envía una clave Idempotency-Key")
    try:
        resultado = registrar_entrada(
            db,
            producto_id=producto_id,
            negocio_id=negocio_id,
            usuario_id=identidad.usuario.usuario_id,
            clave=str(idempotency_key),
            cantidad=datos.cantidad,
            motivo=datos.motivo,
        )
    except (
        ProductoInventarioNoEncontradoError,
        ProductoInactivoError,
        SolicitudInventarioDistintaError,
    ) as exc:
        _resolver_error(exc)
    if resultado.repetida:
        response.status_code = 200
    return resultado.contenido


@router.post("/ajustes", response_model=OperacionInventarioOut, status_code=201)
def crear_ajuste(
    producto_id: int,
    datos: AjusteInventarioCreate,
    response: Response,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
    idempotency_key: UUID | None = Header(None, alias="Idempotency-Key"),
):
    negocio_id = _negocio_visible(db, identidad, producto_id)
    if idempotency_key is None:
        raise HTTPException(428, "Envía una clave Idempotency-Key")
    try:
        resultado = registrar_ajuste(
            db,
            producto_id=producto_id,
            negocio_id=negocio_id,
            usuario_id=identidad.usuario.usuario_id,
            clave=str(idempotency_key),
            saldo_objetivo=datos.saldo_objetivo,
            motivo=datos.motivo,
        )
    except (
        ProductoInventarioNoEncontradoError,
        SaldoSinCambiosError,
        SolicitudInventarioDistintaError,
    ) as exc:
        _resolver_error(exc)
    if resultado.repetida:
        response.status_code = 200
    return resultado.contenido


@router.get("/movimientos", response_model=list[InventarioMovimientoOut])
def listar_movimientos_producto(
    producto_id: int,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    negocio_id = negocio_visible_por_producto(
        db, identidad.usuario.usuario_id, producto_id
    )
    if negocio_id is None:
        raise HTTPException(404, "Producto no encontrado")
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    return listar_movimientos(db, producto_id, limit=limit, offset=offset)


router_negocio = APIRouter(prefix="/negocios", tags=["inventario"])


@router_negocio.get(
    "/{negocio_id}/movimientos", response_model=list[InventarioMovimientoOut]
)
def listar_movimientos_del_negocio(
    negocio_id: int,
    response: Response,
    producto_id: int | None = Query(default=None, gt=0),
    tipo: Literal["entrada", "salida", "ajuste", "reversion_venta"] | None = None,
    desde: date | None = None,
    hasta: date | None = None,
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    if desde and hasta and desde > hasta:
        raise HTTPException(422, "La fecha inicial no puede ser posterior a la final")
    movimientos, total = listar_movimientos_negocio(
        db, negocio_id, producto_id=producto_id, tipo=tipo,
        desde=desde, hasta=hasta, limit=limit, offset=offset,
    )
    response.headers["X-Total-Count"] = str(total)
    return movimientos
