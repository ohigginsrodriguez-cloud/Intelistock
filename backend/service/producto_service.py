"""Casos de uso del catálogo de productos."""

from sqlalchemy import func, or_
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


class SkuDuplicadoError(Exception):
    """Ya existe otro producto con el mismo SKU en el negocio."""


def es_sku_duplicado(exc: IntegrityError) -> bool:
    constraint = getattr(getattr(exc, "orig", None), "diag", None)
    if getattr(constraint, "constraint_name", None) == "uq_productos_negocio_sku":
        return True
    return "productos.negocio_id, productos.sku" in str(exc)


def _validar_sku_libre(
    db: Session, negocio_id: int, sku: str | None, excluir_id: int | None = None
) -> None:
    if not sku:
        return
    consulta = db.query(Producto.producto_id).filter(
        Producto.negocio_id == negocio_id, Producto.sku == sku
    )
    if excluir_id is not None:
        consulta = consulta.filter(Producto.producto_id != excluir_id)
    if consulta.first():
        raise SkuDuplicadoError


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
    _validar_sku_libre(db, producto.negocio_id, producto.sku)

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
        if es_sku_duplicado(exc):
            raise SkuDuplicadoError from exc
        raise
    except Exception:
        db.rollback()
        raise


def listar_productos(
    db: Session,
    negocio_id: int,
    *,
    q: str | None = None,
    activo: bool | None = None,
    existencias: str | None = None,
    orden: str = "nombre",
    limit: int | None = None,
    offset: int = 0,
) -> tuple[list[Producto], int]:
    consulta = db.query(Producto).filter(Producto.negocio_id == negocio_id)
    if q:
        patron = f"%{q.strip().lower()}%"
        consulta = consulta.filter(or_(
            func.lower(Producto.nombre).like(patron),
            func.lower(func.coalesce(Producto.sku, "")).like(patron),
        ))
    if activo is not None:
        consulta = consulta.filter(Producto.activo.is_(activo))
    if existencias == "sin_stock":
        consulta = consulta.filter(Producto.stock_actual == 0)
    elif existencias == "con_stock":
        consulta = consulta.filter(Producto.stock_actual > 0)
    total = consulta.order_by(None).count()
    criterio = {
        "nombre": (func.lower(Producto.nombre), Producto.producto_id),
        "existencias": (Producto.stock_actual, func.lower(Producto.nombre)),
        "existencias_desc": (Producto.stock_actual.desc(), func.lower(Producto.nombre)),
        "precio": (Producto.precio_unitario, func.lower(Producto.nombre)),
        "precio_desc": (Producto.precio_unitario.desc(), func.lower(Producto.nombre)),
        "recientes": (Producto.producto_id.desc(),),
    }.get(orden, (func.lower(Producto.nombre), Producto.producto_id))
    consulta = consulta.order_by(*criterio).offset(offset)
    if limit is not None:
        consulta = consulta.limit(limit)
    return consulta.all(), total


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
        if "sku" in cambios_aplicados:
            _validar_sku_libre(
                db, producto.negocio_id, cambios_aplicados["sku"], producto.producto_id
            )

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
        if es_sku_duplicado(exc):
            raise SkuDuplicadoError from exc
        raise
    except Exception:
        db.rollback()
        raise
