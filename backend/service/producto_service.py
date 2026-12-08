"""Casos de uso del catálogo de productos."""

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from core.clock import ahora_utc
from models.db_models import InventarioMovimiento, Membresia, Producto
from models.schemas import ProductoCreate, ProductoUpdate
from service.auditoria_service import registrar_evento


class ProductoNoEncontradoError(Exception):
    """El producto no existe o no pertenece al negocio solicitado."""


class NombreProductoDuplicadoError(Exception):
    """Ya existe otro producto con el mismo nombre en el negocio."""


def es_nombre_duplicado(exc: IntegrityError) -> bool:
    constraint = getattr(getattr(exc, "orig", None), "diag", None)
    if getattr(constraint, "constraint_name", None) == "uq_productos_negocio_nombre":
        return True
    return "UNIQUE constraint failed: productos.negocio_id, productos.nombre" in str(exc)


def negocio_visible_por_producto(
    db: Session, usuario_id: int, producto_id: int
) -> int | None:
    """Devuelve el negocio del producto si el usuario tiene membresía en él."""
    return (
        db.query(Producto.negocio_id)
        .join(Membresia, Membresia.negocio_id == Producto.negocio_id)
        .filter(
            Producto.producto_id == producto_id,
            Membresia.usuario_id == usuario_id,
        )
        .scalar()
    )


def existe_producto_en_negocio(db: Session, negocio_id: int, producto_id: int) -> bool:
    return (
        db.query(Producto.producto_id)
        .filter_by(negocio_id=negocio_id, producto_id=producto_id)
        .first()
        is not None
    )


def crear_producto(
    db: Session, producto: ProductoCreate, usuario_id: int
) -> Producto:
    if db.query(Producto.producto_id).filter(
        Producto.negocio_id == producto.negocio_id,
        Producto.nombre == producto.nombre,
    ).first():
        raise NombreProductoDuplicadoError

    stock_inicial = producto.stock_actual
    try:
        nuevo = Producto(**producto.model_dump())
        nuevo.stock_actual = 0
        db.add(nuevo)
        db.flush()
        if stock_inicial > 0:
            db.add(
                InventarioMovimiento(
                    producto_id=nuevo.producto_id,
                    tipo_movimiento="entrada",
                    cantidad=stock_inicial,
                    fecha_hora=ahora_utc(),
                    saldo_anterior=0,
                    saldo_resultante=stock_inicial,
                )
            )
            nuevo.stock_actual = stock_inicial
        registrar_evento(
            db,
            usuario_id=usuario_id,
            negocio_id=producto.negocio_id,
            accion="crear_producto",
            recurso="producto",
            recurso_id=nuevo.producto_id,
            detalle={"stock_inicial": stock_inicial},
        )
        db.commit()
        db.refresh(nuevo)
        return nuevo
    except IntegrityError as exc:
        db.rollback()
        if es_nombre_duplicado(exc):
            raise NombreProductoDuplicadoError from exc
        raise
    except Exception:
        db.rollback()
        raise


def listar_productos(db: Session, negocio_id: int) -> list[Producto]:
    return db.query(Producto).filter(Producto.negocio_id == negocio_id).all()


def obtener_producto(db: Session, producto_id: int) -> Producto | None:
    return db.query(Producto).filter(Producto.producto_id == producto_id).first()


def actualizar_producto(
    db: Session, producto_id: int, cambios: ProductoUpdate, usuario_id: int
) -> Producto:
    try:
        producto = (
            db.query(Producto)
            .filter(Producto.producto_id == producto_id)
            .with_for_update()
            .first()
        )
        if not producto:
            raise ProductoNoEncontradoError

        cambios_aplicados = cambios.model_dump(exclude_unset=True)
        nombre_nuevo = cambios_aplicados.get("nombre")
        if nombre_nuevo and db.query(Producto.producto_id).filter(
            Producto.negocio_id == producto.negocio_id,
            Producto.nombre == nombre_nuevo,
            Producto.producto_id != producto.producto_id,
        ).first():
            raise NombreProductoDuplicadoError

        for campo, valor in cambios_aplicados.items():
            setattr(producto, campo, valor)
        registrar_evento(
            db,
            usuario_id=usuario_id,
            negocio_id=producto.negocio_id,
            accion="editar_producto",
            recurso="producto",
            recurso_id=producto.producto_id,
            detalle={"campos": sorted(cambios_aplicados)},
        )
        db.commit()
        db.refresh(producto)
        return producto
    except IntegrityError as exc:
        db.rollback()
        if es_nombre_duplicado(exc):
            raise NombreProductoDuplicadoError from exc
        raise
    except Exception:
        db.rollback()
        raise
