import json
from dataclasses import dataclass
from datetime import date, datetime, time
from hashlib import sha256

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from core.clock import ahora_utc
from core.tiempo import fecha_local_de_venta, filtro_fecha_local
from models.db_models import (
    InventarioMovimiento,
    Membresia,
    Producto,
    Usuario,
    Venta,
    VentaDetalle,
)
from models.schemas import VentaCreate, VentaHistoricaCreate
from service.auditoria_service import registrar_evento


class VentaConMovimientosError(Exception):
    """La venta tiene movimientos de inventario cuyo tratamiento no está definido."""


class ProductoNoDisponibleError(Exception):
    """Producto ajeno, inexistente, inactivo o con stock insuficiente."""

    def __init__(self, mensaje: str, code: str = "producto_no_disponible",
                 productos: list[dict] | None = None):
        super().__init__(mensaje)
        self.code = code
        self.productos = productos or []


class PrecioCambiadoError(Exception):
    """El precio vigente difiere del que vio quien registra la venta."""

    def __init__(self, productos: list[dict]):
        super().__init__("El precio de uno o más productos cambió")
        self.productos = productos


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


def _validar_lineas(datos: VentaCreate, catalogo: dict[int, Producto]) -> None:
    """Valida todas las líneas antes de escribir y reporta cada problema.

    El servidor es la autoridad: usa el precio vigente y el stock bloqueado.
    Si quien registra envió el precio que vio y ya no coincide, la venta se
    rechaza para que confirme el nuevo precio en lugar de cobrar otro importe.
    """
    inactivos, sin_stock, precios = [], [], []
    for linea in datos.detalles:
        producto = catalogo[linea.producto_id]
        if not producto.activo:
            inactivos.append({"producto_id": producto.producto_id, "nombre": producto.nombre})
        elif producto.stock_actual < linea.cantidad:
            sin_stock.append({
                "producto_id": producto.producto_id,
                "nombre": producto.nombre,
                "disponible": producto.stock_actual,
                "solicitado": linea.cantidad,
            })
        elif (
            linea.precio_unitario_esperado is not None
            and linea.precio_unitario_esperado != producto.precio_unitario
        ):
            precios.append({
                "producto_id": producto.producto_id,
                "nombre": producto.nombre,
                "precio_esperado": str(linea.precio_unitario_esperado),
                "precio_actual": str(producto.precio_unitario),
            })
    if inactivos:
        raise ProductoNoDisponibleError(
            "Uno o más productos ya no están activos", "producto_inactivo", inactivos
        )
    if sin_stock:
        raise ProductoNoDisponibleError(
            "Stock insuficiente para la venta", "stock_insuficiente", sin_stock
        )
    if precios:
        raise PrecioCambiadoError(precios)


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

        _validar_lineas(datos, catalogo)

        fecha = ahora_utc()
        venta = Venta(
            negocio_id=datos.negocio_id, fecha_hora=fecha, total=0,
            idempotency_key=clave, solicitud_sha256=huella,
            tipo_venta="actual", origen="caja", registrada_por=usuario_id,
        )
        db.add(venta)
        db.flush()
        total = 0
        detalles = []
        for linea in datos.detalles:
            producto = catalogo[linea.producto_id]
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
            tipo_venta="historica", origen="captura_manual",
            registrada_por=usuario_id,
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


@dataclass(frozen=True)
class FiltrosVentas:
    desde: date | None = None
    hasta: date | None = None
    tipo_venta: str | None = None
    estado: str | None = None
    origen: str | None = None
    producto_id: int | None = None
    venta_id: int | None = None
    registrada_por: int | None = None


def _consulta_ventas(db: Session, negocio_id: int, filtros: FiltrosVentas):
    consulta = db.query(Venta).filter(Venta.negocio_id == negocio_id)
    if filtros.venta_id is not None:
        consulta = consulta.filter(Venta.venta_id == filtros.venta_id)
    if filtros.tipo_venta:
        consulta = consulta.filter(Venta.tipo_venta == filtros.tipo_venta)
    if filtros.estado:
        consulta = consulta.filter(Venta.estado == filtros.estado)
    if filtros.origen:
        consulta = consulta.filter(Venta.origen == filtros.origen)
    if filtros.registrada_por is not None:
        consulta = consulta.filter(Venta.registrada_por == filtros.registrada_por)
    if filtros.producto_id is not None:
        consulta = consulta.filter(
            Venta.venta_id.in_(
                db.query(VentaDetalle.venta_id).filter(
                    VentaDetalle.producto_id == filtros.producto_id
                )
            )
        )
    condiciones = filtro_fecha_local(
        Venta.fecha_hora, Venta.tipo_venta, filtros.desde, filtros.hasta
    )
    if condiciones:
        consulta = consulta.filter(*condiciones)
    return consulta


def _resumen_lineas(db: Session, venta_ids: list[int]) -> dict[int, tuple[int, int]]:
    if not venta_ids:
        return {}
    return {
        venta_id: (int(lineas), int(unidades or 0))
        for venta_id, lineas, unidades in db.query(
            VentaDetalle.venta_id,
            func.count(VentaDetalle.venta_detalle_id),
            func.sum(VentaDetalle.cantidad),
        ).filter(VentaDetalle.venta_id.in_(venta_ids)).group_by(VentaDetalle.venta_id)
    }


def _nombres_usuarios(db: Session, ids: set[int | None]) -> dict[int, str]:
    ids = {usuario_id for usuario_id in ids if usuario_id is not None}
    if not ids:
        return {}
    return dict(
        db.query(Usuario.usuario_id, Usuario.username).filter(Usuario.usuario_id.in_(ids))
    )


def _venta_resumen(venta: Venta, lineas: tuple[int, int], nombres: dict[int, str]) -> dict:
    return {
        "venta_id": venta.venta_id,
        "negocio_id": venta.negocio_id,
        "fecha_hora": venta.fecha_hora,
        "fecha_local": (
            fecha_local_de_venta(venta.fecha_hora, venta.tipo_venta)
            if venta.fecha_hora else None
        ),
        "total": venta.total,
        "tipo_venta": venta.tipo_venta,
        "origen": venta.origen,
        "estado": venta.estado,
        "anulada_en": venta.anulada_en,
        "anulada_por": venta.anulada_por,
        "anulada_por_nombre": nombres.get(venta.anulada_por),
        "motivo_anulacion": venta.motivo_anulacion,
        "registrada_por": venta.registrada_por,
        "registrada_por_nombre": nombres.get(venta.registrada_por),
        "importacion_id": venta.importacion_id,
        "lineas": lineas[0],
        "unidades": lineas[1],
    }


def listar_ventas(
    db: Session, negocio_id: int, limit: int = 100, offset: int = 0,
    filtros: FiltrosVentas | None = None, orden: str = "recientes",
) -> tuple[list[dict], int]:
    consulta = _consulta_ventas(db, negocio_id, filtros or FiltrosVentas())
    total = consulta.order_by(None).count()
    if orden == "antiguas":
        consulta = consulta.order_by(Venta.fecha_hora.asc(), Venta.venta_id.asc())
    elif orden == "total_desc":
        consulta = consulta.order_by(Venta.total.desc(), Venta.venta_id.desc())
    else:
        consulta = consulta.order_by(Venta.fecha_hora.desc(), Venta.venta_id.desc())
    ventas = consulta.offset(offset).limit(limit).all()
    lineas = _resumen_lineas(db, [venta.venta_id for venta in ventas])
    nombres = _nombres_usuarios(
        db, {v.registrada_por for v in ventas} | {v.anulada_por for v in ventas}
    )
    return [
        _venta_resumen(venta, lineas.get(venta.venta_id, (0, 0)), nombres)
        for venta in ventas
    ], total


MAXIMO_EXPORTACION = 20000


class ExportacionDemasiadoGrandeError(Exception):
    pass


def exportar_ventas(
    db: Session, negocio_id: int, filtros: FiltrosVentas
) -> list[dict]:
    """Todas las ventas que cumplen los filtros (no solo la página visible)."""
    consulta = _consulta_ventas(db, negocio_id, filtros)
    if consulta.order_by(None).count() > MAXIMO_EXPORTACION:
        raise ExportacionDemasiadoGrandeError
    ventas, _ = listar_ventas(
        db, negocio_id, limit=MAXIMO_EXPORTACION, offset=0, filtros=filtros
    )
    return ventas


def obtener_venta(db: Session, venta_id: int) -> Venta | None:
    return db.query(Venta).filter(Venta.venta_id == venta_id).first()


def detalle_venta(db: Session, venta: Venta) -> dict:
    lineas = _resumen_lineas(db, [venta.venta_id]).get(venta.venta_id, (0, 0))
    nombres = _nombres_usuarios(db, {venta.registrada_por, venta.anulada_por})
    productos = {
        producto.producto_id: producto
        for producto in db.query(Producto).filter(
            Producto.producto_id.in_([d.producto_id for d in venta.detalles])
        )
    }
    return {
        **_venta_resumen(venta, lineas, nombres),
        "detalles": [
            {
                "producto_id": detalle.producto_id,
                "nombre_producto": getattr(productos.get(detalle.producto_id), "nombre", None),
                "sku": getattr(productos.get(detalle.producto_id), "sku", None),
                "cantidad": detalle.cantidad,
                "precio_unitario_venta": detalle.precio_unitario_venta,
                "subtotal": detalle.precio_unitario_venta * detalle.cantidad,
            }
            for detalle in venta.detalles
        ],
    }
