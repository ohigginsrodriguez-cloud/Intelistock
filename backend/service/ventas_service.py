from sqlalchemy.orm import Session

from models.db_models import InventarioMovimiento, Producto, Venta, VentaDetalle
from models.schemas import VentaCreate
from service.auth_service import ahora_utc


class VentaConMovimientosError(Exception):
    """La venta tiene movimientos de inventario cuyo tratamiento no está definido."""


class ProductoNoDisponibleError(Exception):
    """Producto ajeno, inexistente o con stock insuficiente."""


def registrar_venta(datos: VentaCreate, db: Session) -> dict:
    """Descuenta stock agregado y registra ticket y movimientos atómicamente.

    Bloquea productos en orden estable para evitar sobreventas y deadlocks.
    Las importaciones históricas siguen sin alterar existencias.
    """
    try:
        ids = sorted(linea.producto_id for linea in datos.detalles)
        productos = db.query(Producto).filter(
            Producto.negocio_id == datos.negocio_id,
            Producto.producto_id.in_(ids),
        ).order_by(Producto.producto_id).with_for_update().all()
        catalogo = {producto.producto_id: producto for producto in productos}
        if len(catalogo) != len(ids):
            raise ProductoNoDisponibleError("Producto no encontrado en este negocio")

        fecha = ahora_utc()
        venta = Venta(negocio_id=datos.negocio_id, fecha_hora=fecha, total=0)
        db.add(venta)
        db.flush()
        total = 0
        detalles = []
        for linea in datos.detalles:
            producto = catalogo[linea.producto_id]
            if producto.stock_actual < linea.cantidad:
                raise ProductoNoDisponibleError("Stock insuficiente para la venta")
            precio = producto.precio_unitario
            producto.stock_actual -= linea.cantidad
            total += precio * linea.cantidad
            db.add(VentaDetalle(
                venta_id=venta.venta_id, producto_id=producto.producto_id,
                cantidad=linea.cantidad, precio_unitario_venta=precio,
            ))
            db.add(InventarioMovimiento(
                producto_id=producto.producto_id, tipo_movimiento="salida",
                cantidad=linea.cantidad, fecha_hora=fecha,
                referencia_venta_id=venta.venta_id,
            ))
            detalles.append({
                "producto_id": producto.producto_id, "cantidad": linea.cantidad,
                "precio_unitario_venta": str(precio),
            })
        venta.total = total
        venta_id = venta.venta_id
        db.commit()
        return {
            "venta_id": venta_id, "negocio_id": datos.negocio_id,
            "fecha_hora": fecha.isoformat(), "total": str(total),
            "detalles": detalles,
        }
    except Exception:
        db.rollback()
        raise


def eliminar_venta(venta_id: int, db: Session) -> bool:
    """Elimina una venta sin dejar detalles huérfanos.

    No revierte existencias: las ventas históricas importadas no modifican stock.
    Si hay movimientos vinculados, se rechaza el borrado hasta definir su
    tratamiento contable.
    """
    venta = db.get(Venta, venta_id)
    if venta is None:
        return False
    if db.query(InventarioMovimiento.movimiento_id).filter(
        InventarioMovimiento.referencia_venta_id == venta_id
    ).first():
        raise VentaConMovimientosError

    try:
        db.query(VentaDetalle).filter(VentaDetalle.venta_id == venta_id).delete(
            synchronize_session=False
        )
        db.delete(venta)
        db.commit()
    except Exception:
        db.rollback()
        raise
    return True
