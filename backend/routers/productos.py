from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Response
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from database import get_db
from models.schemas import (
    BajaProductoOut,
    MotivoAdministrativoCreate,
    ProductoCreate,
    ProductoOut,
    ProductoUpdate,
)
from security.dependencies import (
    Identidad,
    exigir_permiso,
    identidad_actual,
    identidad_con_csrf,
)
from security.permissions import Permiso
from service import producto_service
from service.ciclo_vida_service import (
    ProductoYaInactivoError,
    RecursoNoEncontradoError,
    SolicitudAdministrativaDistintaError,
    dar_baja_producto,
)
from service.producto_service import (
    NombreProductoDuplicadoError,
    ProductoNoEncontradoError,
    SkuDuplicadoError,
)

router = APIRouter(prefix="/productos", tags=["productos"])


def _negocio_visible(db: Session, identidad: Identidad, producto_id: int) -> int:
    negocio_id = producto_service.negocio_visible_por_producto(
        db, identidad.usuario.usuario_id, producto_id
    )
    if negocio_id is None:
        raise HTTPException(404, "Producto no encontrado")
    exigir_permiso(db, identidad, negocio_id, Permiso.ADMINISTRAR)
    return negocio_id


@router.post("/", response_model=ProductoOut)
def crear_producto(
    producto: ProductoCreate, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    exigir_permiso(db, identidad, producto.negocio_id, Permiso.ADMINISTRAR)
    try:
        return producto_service.crear_producto(
            db, producto, identidad.usuario.usuario_id
        )
    except NombreProductoDuplicadoError as exc:
        raise HTTPException(409, "Ya existe un producto con ese nombre") from exc
    except SkuDuplicadoError as exc:
        raise HTTPException(409, "Ya existe un producto con ese SKU") from exc
    except OperationalError as exc:
        raise HTTPException(503, "Base de datos no disponible") from exc


@router.get("/", response_model=list[ProductoOut])
def listar_productos(
    negocio_id: int,
    response: Response,
    q: str | None = Query(default=None, max_length=100),
    activo: bool | None = None,
    existencias: Literal["sin_stock", "con_stock"] | None = None,
    orden: Literal[
        "nombre", "existencias", "existencias_desc", "precio", "precio_desc", "recientes"
    ] = "nombre",
    limit: int | None = Query(default=None, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    """Sin ``limit`` devuelve todo el catálogo (compatibilidad); el total va en
    ``X-Total-Count``."""
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    try:
        productos, total = producto_service.listar_productos(
            db, negocio_id, q=q, activo=activo, existencias=existencias,
            orden=orden, limit=limit, offset=offset,
        )
    except OperationalError:
        raise HTTPException(503, "Base de datos no disponible")
    response.headers["X-Total-Count"] = str(total)
    return productos


@router.get("/{producto_id}", response_model=ProductoOut)
def obtener_producto(
    producto_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    try:
        negocio_id = producto_service.negocio_visible_por_producto(
            db, identidad.usuario.usuario_id, producto_id
        )
        if negocio_id is None:
            raise HTTPException(status_code=404, detail="Producto no encontrado")
        exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
        return producto_service.obtener_producto(db, producto_id)
    except OperationalError:
        raise HTTPException(503, "Base de datos no disponible")


@router.patch("/{producto_id}", response_model=ProductoOut)
def actualizar_producto(
    producto_id: int, cambios: ProductoUpdate, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    try:
        _negocio_visible(db, identidad, producto_id)
        return producto_service.actualizar_producto(
            db, producto_id, cambios, identidad.usuario.usuario_id
        )
    except ProductoNoEncontradoError as exc:
        raise HTTPException(status_code=404, detail="Producto no encontrado") from exc
    except NombreProductoDuplicadoError as exc:
        raise HTTPException(409, "Ya existe un producto con ese nombre") from exc
    except SkuDuplicadoError as exc:
        raise HTTPException(409, "Ya existe un producto con ese SKU") from exc
    except OperationalError as exc:
        raise HTTPException(503, "Base de datos no disponible") from exc


@router.post("/{producto_id}/baja", response_model=BajaProductoOut, status_code=201)
def dar_baja(
    producto_id: int,
    datos: MotivoAdministrativoCreate,
    response: Response,
    db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
    idempotency_key: UUID | None = Header(None, alias="Idempotency-Key"),
):
    negocio_id = _negocio_visible(db, identidad, producto_id)
    if idempotency_key is None:
        raise HTTPException(428, "Envía una clave Idempotency-Key")
    try:
        resultado = dar_baja_producto(
            db,
            producto_id=producto_id,
            negocio_id=negocio_id,
            usuario_id=identidad.usuario.usuario_id,
            clave=str(idempotency_key),
            motivo=datos.motivo,
        )
    except RecursoNoEncontradoError:
        raise HTTPException(404, "Producto no encontrado")
    except ProductoYaInactivoError:
        raise HTTPException(409, "El producto ya está inactivo")
    except SolicitudAdministrativaDistintaError:
        raise HTTPException(409, "La clave ya se utilizó para otra operación")
    if resultado.repetida:
        response.status_code = 200
    return resultado.contenido
