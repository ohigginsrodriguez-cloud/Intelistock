from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError, OperationalError
from sqlalchemy.orm import Session

from database import get_db
from models.db_models import InventarioMovimiento, Producto, VentaDetalle
from models.schemas import ProductoCreate, ProductoOut, ProductoUpdate
from security.dependencies import (
    Identidad,
    exigir_permiso,
    identidad_actual,
    identidad_con_csrf,
)
from security.permissions import Permiso
from service.auditoria_service import registrar_evento

router = APIRouter(prefix="/productos", tags=["productos"])


def _es_nombre_duplicado(exc: IntegrityError) -> bool:
    constraint = getattr(getattr(exc, "orig", None), "diag", None)
    if getattr(constraint, "constraint_name", None) == "uq_productos_negocio_nombre":
        return True
    return "UNIQUE constraint failed: productos.negocio_id, productos.nombre" in str(exc)


@router.post("/", response_model=ProductoOut)
def crear_producto(
    producto: ProductoCreate, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    exigir_permiso(db, identidad, producto.negocio_id, Permiso.ADMINISTRAR)
    try:
        if db.query(Producto.producto_id).filter(
            Producto.negocio_id == producto.negocio_id,
            Producto.nombre == producto.nombre,
        ).first():
            raise HTTPException(409, "Ya existe un producto con ese nombre")
        nuevo = Producto(**producto.model_dump())
        db.add(nuevo)
        db.flush()
        registrar_evento(
            db, usuario_id=identidad.usuario.usuario_id,
            negocio_id=producto.negocio_id, accion="crear_producto",
            recurso="producto", recurso_id=nuevo.producto_id,
            detalle={"stock_inicial": producto.stock_actual},
        )
        db.commit()
        db.refresh(nuevo)
        return nuevo
    except IntegrityError as exc:
        db.rollback()
        if _es_nombre_duplicado(exc):
            raise HTTPException(409, "Ya existe un producto con ese nombre") from exc
        raise
    except OperationalError as exc:
        db.rollback()
        raise HTTPException(503, "Base de datos no disponible") from exc
    except Exception:
        db.rollback()
        raise


@router.get("/", response_model=list[ProductoOut])
def listar_productos(
    negocio_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    exigir_permiso(db, identidad, negocio_id, Permiso.CONSULTAR)
    try:
        return db.query(Producto).filter(Producto.negocio_id == negocio_id).all()
    except OperationalError:
        raise HTTPException(503, "Base de datos no disponible")


@router.get("/{producto_id}", response_model=ProductoOut)
def obtener_producto(
    producto_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_actual),
):
    try:
        producto = (
            db.query(Producto).filter(Producto.producto_id == producto_id).first()
        )
        if not producto:
            raise HTTPException(status_code=404, detail="Producto no encontrado")
        exigir_permiso(db, identidad, producto.negocio_id, Permiso.CONSULTAR)
        return producto
    except OperationalError:
        raise HTTPException(503, "Base de datos no disponible")


@router.patch("/{producto_id}", response_model=ProductoOut)
def actualizar_producto(
    producto_id: int, cambios: ProductoUpdate, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    try:
        producto = (
            db.query(Producto).filter(Producto.producto_id == producto_id)
            .with_for_update().first()
        )
        if not producto:
            raise HTTPException(status_code=404, detail="Producto no encontrado")
        exigir_permiso(db, identidad, producto.negocio_id, Permiso.ADMINISTRAR)
        cambios_aplicados = cambios.model_dump(exclude_unset=True)
        nombre_nuevo = cambios_aplicados.get("nombre")
        if nombre_nuevo and db.query(Producto.producto_id).filter(
            Producto.negocio_id == producto.negocio_id,
            Producto.nombre == nombre_nuevo,
            Producto.producto_id != producto.producto_id,
        ).first():
            raise HTTPException(409, "Ya existe un producto con ese nombre")
        for campo, valor in cambios_aplicados.items():
            setattr(producto, campo, valor)
        registrar_evento(
            db, usuario_id=identidad.usuario.usuario_id,
            negocio_id=producto.negocio_id, accion="editar_producto",
            recurso="producto", recurso_id=producto.producto_id,
            detalle={"campos": sorted(cambios_aplicados)},
        )
        db.commit()
        db.refresh(producto)
        return producto
    except IntegrityError as exc:
        db.rollback()
        if _es_nombre_duplicado(exc):
            raise HTTPException(409, "Ya existe un producto con ese nombre") from exc
        raise
    except OperationalError as exc:
        db.rollback()
        raise HTTPException(503, "Base de datos no disponible") from exc


@router.delete("/{producto_id}")
def eliminar_producto(
    producto_id: int, db: Session = Depends(get_db),
    identidad: Identidad = Depends(identidad_con_csrf),
):
    try:
        producto = (
            db.query(Producto).filter(Producto.producto_id == producto_id)
            .with_for_update().first()
        )
        if not producto:
            raise HTTPException(status_code=404, detail="Producto no encontrado")
        exigir_permiso(db, identidad, producto.negocio_id, Permiso.ADMINISTRAR)
        tiene_ventas = db.query(VentaDetalle.venta_detalle_id).filter(
            VentaDetalle.producto_id == producto_id
        ).first() is not None
        tiene_movimientos = db.query(InventarioMovimiento.movimiento_id).filter(
            InventarioMovimiento.producto_id == producto_id
        ).first() is not None
        if tiene_ventas or tiene_movimientos:
            raise HTTPException(
                409,
                "No se puede eliminar un producto con ventas o movimientos vinculados",
            )
        negocio_id = producto.negocio_id
        db.delete(producto)
        db.flush()
        registrar_evento(
            db, usuario_id=identidad.usuario.usuario_id,
            negocio_id=negocio_id, accion="eliminar_producto",
            recurso="producto", recurso_id=producto_id,
        )
        db.commit()
        return {"mensaje": "Producto eliminado"}
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            409,
            "No se puede eliminar un producto con ventas o movimientos vinculados",
        )
    except OperationalError:
        db.rollback()
        raise HTTPException(503, "Base de datos no disponible")
    except Exception:
        db.rollback()
        raise
