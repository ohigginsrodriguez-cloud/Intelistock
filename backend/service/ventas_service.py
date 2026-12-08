import json
from datetime import datetime, time
from hashlib import sha256

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from core.clock import ahora_utc
from models.db_models import (
    InventarioMovimiento,
    Membresia,
    Producto,
    Venta,
    VentaDetalle,
)
from models.schemas import VentaCreate, VentaHistoricaCreate
from service.auditoria_service import registrar_evento


class VentaConMovimientosError(Exception):
    """La venta tiene movimientos de inventario cuyo tratamiento no está definido."""


class ProductoNoDisponibleError(Exception):
    """Producto ajeno, inexistente o con stock insuficiente."""


class SolicitudIdempotenteDistintaError(Exception):
    """Una clave de venta ya se utilizó para un contenido diferente."""


def _huella_venta(datos: VentaCreate) -> str:
    lineas = sorted((linea.producto_id, linea.cantidad) for linea in datos.detalles)
    return sha256(json.dumps(lineas, separators=(",", ":")).encode()).hexdigest()


def _venta_existente(
    datos: VentaCreate | VentaHistoricaCreate, db: Session, clave: str, huella: str
) -> dict | None:
    venta = db.query(Venta).filter_by(
        negocio_id=datos.negocio_id, idempotency_key=clave
    ).first()
    if venta is None:
        return None
    if venta.solicitud_sha256 != huella:
        raise SolicitudIdempotenteDistintaError
    return {
        "venta_id": venta.venta_id, "negocio_id": venta.negocio_id,
        "fecha_hora": venta.fecha_hora.isoformat(), "total": str(venta.total),
        "detalles": [
            {
                "producto_id": linea.producto_id, "cantidad": linea.cantidad,
                "precio_unitario_venta": str(linea.precio_unitario_venta),
            }
            for linea in venta.detalles
        ],
    }


def registrar_venta(
    datos: VentaCreate, db: Session, clave: str, usuario_id: int | None = None
) -> dict:
    """Descuenta stock agregado y registra ticket y movimientos atómicamente.

    Bloquea productos en orden estable para evitar sobreventas y deadlocks.
    Las importaciones históricas siguen sin alterar existencias.
    """
    huella = _huella_venta(datos)
    try:
        repetida = _venta_existente(datos, db, clave, huella)
        if repetida is not None:
            return repetida
        ids = sorted(linea.producto_id for linea in datos.detalles)
        productos = db.query(Producto).filter(
            Producto.negocio_id == datos.negocio_id,
            Producto.producto_id.in_(ids),
        ).order_by(Producto.producto_id).with_for_update().all()
        catalogo = {producto.producto_id: producto for producto in productos}
        if len(catalogo) != len(ids):
            raise ProductoNoDisponibleError("Producto no encontrado en este negocio")

        # Una solicitud paralela pudo terminar mientras esperábamos los bloqueos.
        repetida = _venta_existente(datos, db, clave, huella)
        if repetida is not None:
            return repetida

        fecha = ahora_utc()
        venta = Venta(
            negocio_id=datos.negocio_id, fecha_hora=fecha, total=0,
            idempotency_key=clave, solicitud_sha256=huella,
            tipo_venta="actual",
        )
        db.add(venta)
        db.flush()
        total = 0
        detalles = []
        for linea in datos.detalles:
            producto = catalogo[linea.producto_id]
            if not producto.activo:
                raise ProductoNoDisponibleError("El producto está inactivo")
            if producto.stock_actual < linea.cantidad:
                raise ProductoNoDisponibleError("Stock insuficiente para la venta")
            precio = producto.precio_unitario
            saldo_anterior = producto.stock_actual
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
                saldo_anterior=saldo_anterior,
                saldo_resultante=producto.stock_actual,
            ))
            detalles.append({
                "producto_id": producto.producto_id, "cantidad": linea.cantidad,
                "precio_unitario_venta": str(precio),
            })
        registrar_evento(
            db, usuario_id=usuario_id, negocio_id=datos.negocio_id,
            accion="registrar_venta", recurso="venta", recurso_id=venta.venta_id,
            detalle={"idempotency_key": clave},
        )
        venta.total = total
        venta_id = venta.venta_id
        db.commit()
        return {
            "venta_id": venta_id, "negocio_id": datos.negocio_id,
            "fecha_hora": fecha.isoformat(), "total": str(total),
            "detalles": detalles,
        }
    except IntegrityError:
        # Productos distintos pueden procesarse a la vez con la misma clave.
        db.rollback()
        repetida = _venta_existente(datos, db, clave, huella)
        if repetida is not None:
            return repetida
        raise
    except Exception:
        db.rollback()
        raise


def registrar_venta_historica(
    datos: VentaHistoricaCreate, db: Session, clave: str, usuario_id: int | None = None
) -> dict:
    """Registra un ticket pasado sin modificar el inventario actual."""
    contenido = {
        "fecha": datos.fecha.isoformat(),
        "detalles": sorted(
            (linea.producto_id, linea.cantidad, str(linea.precio_unitario))
            for linea in datos.detalles
        ),
    }
    huella = sha256(
        json.dumps(contenido, separators=(",", ":"), sort_keys=True).encode()
    ).hexdigest()
    repetida = _venta_existente(datos, db, clave, huella)
    if repetida is not None:
        return repetida

    ids = [linea.producto_id for linea in datos.detalles]
    productos = db.query(Producto.producto_id).filter(
        Producto.negocio_id == datos.negocio_id,
        Producto.producto_id.in_(ids),
    ).all()
    if len(productos) != len(ids):
        raise ProductoNoDisponibleError("Producto no encontrado en este negocio")

    try:
        fecha = datetime.combine(datos.fecha, time.min)
        venta = Venta(
            negocio_id=datos.negocio_id, fecha_hora=fecha, total=0,
            idempotency_key=clave, solicitud_sha256=huella,
            tipo_venta="historica",
        )
        db.add(venta)
        db.flush()
        total = 0
        detalles = []
        for linea in datos.detalles:
            total += linea.precio_unitario * linea.cantidad
            db.add(VentaDetalle(
                venta_id=venta.venta_id, producto_id=linea.producto_id,
                cantidad=linea.cantidad,
                precio_unitario_venta=linea.precio_unitario,
            ))
            detalles.append({
                "producto_id": linea.producto_id, "cantidad": linea.cantidad,
                "precio_unitario_venta": str(linea.precio_unitario),
            })
        venta.total = total
        registrar_evento(
            db, usuario_id=usuario_id, negocio_id=datos.negocio_id,
            accion="registrar_venta_historica_manual",
            recurso="venta", recurso_id=venta.venta_id,
            detalle={"idempotency_key": clave, "origen": "captura_manual"},
        )
        venta_id = venta.venta_id
        db.commit()
        return {
            "venta_id": venta_id, "negocio_id": datos.negocio_id,
            "fecha_hora": fecha.isoformat(), "total": str(total),
            "detalles": detalles,
        }
    except IntegrityError:
        db.rollback()
        repetida = _venta_existente(datos, db, clave, huella)
        if repetida is not None:
            return repetida
        raise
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


def negocio_visible_por_venta(
    db: Session, usuario_id: int, venta_id: int
) -> int | None:
    """Devuelve el negocio de la venta si el usuario tiene membresía en él."""
    return (
        db.query(Venta.negocio_id)
        .join(Membresia, Membresia.negocio_id == Venta.negocio_id)
        .filter(
            Venta.venta_id == venta_id,
            Membresia.usuario_id == usuario_id,
        )
        .scalar()
    )


def listar_ventas(
    db: Session, negocio_id: int, limit: int = 100, offset: int = 0
) -> list[Venta]:
    return (
        db.query(Venta)
        .filter(Venta.negocio_id == negocio_id)
        .order_by(Venta.venta_id.desc())
        .offset(offset)
        .limit(limit)
        .all()
    )


def obtener_venta(db: Session, venta_id: int) -> Venta | None:
    return db.query(Venta).filter(Venta.venta_id == venta_id).first()
