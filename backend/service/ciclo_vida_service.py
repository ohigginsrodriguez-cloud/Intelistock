import json
from dataclasses import dataclass
from hashlib import sha256
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from core.clock import ahora_utc
from models.db_models import (
    InventarioMovimiento,
    OperacionAdministrativa,
    Producto,
    Venta,
)
from service.auditoria_service import registrar_evento


class RecursoNoEncontradoError(Exception):
    """La venta o el producto no pertenecen al negocio indicado."""


class SolicitudAdministrativaDistintaError(Exception):
    """La clave ya se utilizó con otro contenido o recurso."""


class VentaHistoricaNoAnulableError(Exception):
    """Las ventas históricas no modificaron stock y no se pueden anular."""


class VentaYaAnuladaError(Exception):
    """La venta ya fue anulada mediante otra operación."""


class ProductoYaInactivoError(Exception):
    """El producto ya fue dado de baja mediante otra operación."""


@dataclass(frozen=True)
class ResultadoAdministrativo:
    contenido: dict
    repetida: bool


def _normalizar(*, clave: str, motivo: str) -> tuple[str, str]:
    clave = str(UUID(clave))
    if not isinstance(motivo, str):
        raise ValueError("Motivo no válido")
    motivo = motivo.strip()
    if not motivo or len(motivo) > 500:
        raise ValueError("Motivo no válido")
    return clave, motivo


def _huella(*, tipo: str, recurso_id: int, motivo: str) -> str:
    contenido = {"motivo": motivo, "recurso_id": recurso_id, "tipo": tipo}
    return sha256(
        json.dumps(contenido, separators=(",", ":"), sort_keys=True).encode()
    ).hexdigest()


def _operacion_dict(operacion: OperacionAdministrativa) -> dict:
    return {
        "operacion_id": operacion.operacion_id,
        "negocio_id": operacion.negocio_id,
        "tipo": operacion.tipo,
        "idempotency_key": operacion.idempotency_key,
        "motivo": operacion.motivo,
        "usuario_id": operacion.usuario_id,
        "fecha_hora": operacion.fecha_hora,
        "producto_id": operacion.producto_id,
        "venta_id": operacion.venta_id,
    }


def _venta_dict(venta: Venta) -> dict:
    return {
        "venta_id": venta.venta_id,
        "negocio_id": venta.negocio_id,
        "fecha_hora": venta.fecha_hora,
        "total": venta.total,
        "tipo_venta": venta.tipo_venta,
        "estado": venta.estado,
        "anulada_en": venta.anulada_en,
        "anulada_por": venta.anulada_por,
        "motivo_anulacion": venta.motivo_anulacion,
    }


def _movimiento_dict(movimiento: InventarioMovimiento) -> dict:
    return {
        "movimiento_id": movimiento.movimiento_id,
        "producto_id": movimiento.producto_id,
        "tipo_movimiento": movimiento.tipo_movimiento,
        "cantidad": movimiento.cantidad,
        "fecha_hora": movimiento.fecha_hora,
        "referencia_venta_id": movimiento.referencia_venta_id,
        "operacion_id": movimiento.operacion_id,
        "saldo_anterior": movimiento.saldo_anterior,
        "saldo_resultante": movimiento.saldo_resultante,
    }


def _resultado_anulacion(
    db: Session,
    operacion: OperacionAdministrativa,
    venta: Venta,
    *,
    repetida: bool,
) -> ResultadoAdministrativo:
    movimientos = (
        db.query(InventarioMovimiento)
        .filter_by(operacion_id=operacion.operacion_id)
        .order_by(InventarioMovimiento.movimiento_id)
        .all()
    )
    return ResultadoAdministrativo(
        contenido={
            "operacion": _operacion_dict(operacion),
            "venta": _venta_dict(venta),
            "estado": venta.estado,
            "lineas_restauradas": [_movimiento_dict(m) for m in movimientos],
        },
        repetida=repetida,
    )


def _producto_dict(producto: Producto) -> dict:
    return {
        "producto_id": producto.producto_id,
        "negocio_id": producto.negocio_id,
        "categoria_id": producto.categoria_id,
        "nombre": producto.nombre,
        "precio_unitario": producto.precio_unitario,
        "stock_actual": producto.stock_actual,
        "activo": producto.activo,
        "dado_baja_en": producto.dado_baja_en,
        "dado_baja_por": producto.dado_baja_por,
        "motivo_baja": producto.motivo_baja,
    }


def _resultado_baja(
    operacion: OperacionAdministrativa,
    producto: Producto,
    *,
    repetida: bool,
) -> ResultadoAdministrativo:
    return ResultadoAdministrativo(
        contenido={
            "operacion": _operacion_dict(operacion),
            "producto": _producto_dict(producto),
        },
        repetida=repetida,
    )


def _buscar_operacion(
    db: Session, *, negocio_id: int, clave: str, huella: str
) -> OperacionAdministrativa | None:
    operacion = db.query(OperacionAdministrativa).filter_by(
        negocio_id=negocio_id, idempotency_key=clave
    ).first()
    if operacion is not None and operacion.solicitud_sha256 != huella:
        raise SolicitudAdministrativaDistintaError
    return operacion


def _es_colision_idempotencia(exc: IntegrityError) -> bool:
    diagnostico = getattr(getattr(exc, "orig", None), "diag", None)
    if (
        getattr(diagnostico, "constraint_name", None)
        == "uq_operaciones_administrativas_negocio_clave"
    ):
        return True
    return (
        "operaciones_administrativas.negocio_id, "
        "operaciones_administrativas.idempotency_key"
    ) in str(getattr(exc, "orig", exc))


def anular_venta(
    db: Session,
    *,
    venta_id: int,
    negocio_id: int,
    usuario_id: int,
    clave: str,
    motivo: str,
) -> ResultadoAdministrativo:
    clave, motivo = _normalizar(clave=clave, motivo=motivo)
    huella = _huella(tipo="anulacion_venta", recurso_id=venta_id, motivo=motivo)
    try:
        operacion = _buscar_operacion(
            db, negocio_id=negocio_id, clave=clave, huella=huella
        )
        if operacion is not None:
            venta = db.query(Venta).filter_by(
                venta_id=venta_id, negocio_id=negocio_id
            ).one_or_none()
            if venta is None:
                raise RecursoNoEncontradoError
            return _resultado_anulacion(db, operacion, venta, repetida=True)

        venta = (
            db.query(Venta)
            .filter_by(venta_id=venta_id, negocio_id=negocio_id)
            .with_for_update()
            .one_or_none()
        )
        if venta is None:
            raise RecursoNoEncontradoError

        # Otra solicitud pudo finalizar mientras se esperaba el bloqueo de la venta.
        operacion = _buscar_operacion(
            db, negocio_id=negocio_id, clave=clave, huella=huella
        )
        if operacion is not None:
            return _resultado_anulacion(db, operacion, venta, repetida=True)
        if venta.tipo_venta != "actual":
            raise VentaHistoricaNoAnulableError
        if venta.estado != "vigente":
            raise VentaYaAnuladaError

        detalles = list(venta.detalles)
        ids = sorted(detalle.producto_id for detalle in detalles)
        productos = (
            db.query(Producto)
            .filter(
                Producto.negocio_id == negocio_id,
                Producto.producto_id.in_(ids),
            )
            .order_by(Producto.producto_id)
            .with_for_update()
            .all()
        )
        catalogo = {producto.producto_id: producto for producto in productos}
        if len(catalogo) != len(ids):
            raise RecursoNoEncontradoError

        fecha = ahora_utc()
        operacion = OperacionAdministrativa(
            negocio_id=negocio_id,
            tipo="anulacion_venta",
            idempotency_key=clave,
            solicitud_sha256=huella,
            motivo=motivo,
            usuario_id=usuario_id,
            fecha_hora=fecha,
            venta_id=venta_id,
        )
        db.add(operacion)
        db.flush()
        movimientos = []
        for detalle in detalles:
            producto = catalogo[detalle.producto_id]
            saldo_anterior = producto.stock_actual
            saldo_resultante = saldo_anterior + detalle.cantidad
            producto.stock_actual = saldo_resultante
            movimiento = InventarioMovimiento(
                producto_id=producto.producto_id,
                tipo_movimiento="reversion_venta",
                cantidad=detalle.cantidad,
                fecha_hora=fecha,
                referencia_venta_id=venta_id,
                operacion_id=operacion.operacion_id,
                saldo_anterior=saldo_anterior,
                saldo_resultante=saldo_resultante,
            )
            db.add(movimiento)
            movimientos.append(movimiento)
        venta.estado = "anulada"
        venta.anulada_en = fecha
        venta.anulada_por = usuario_id
        venta.motivo_anulacion = motivo
        db.flush()
        registrar_evento(
            db,
            usuario_id=usuario_id,
            negocio_id=negocio_id,
            accion="anular_venta",
            recurso="venta",
            recurso_id=venta_id,
            detalle={
                "idempotency_key": clave,
                "motivo": motivo,
                "operacion_id": operacion.operacion_id,
            },
        )
        contenido = {
            "operacion": _operacion_dict(operacion),
            "venta": _venta_dict(venta),
            "estado": venta.estado,
            "lineas_restauradas": [_movimiento_dict(m) for m in movimientos],
        }
        db.commit()
        return ResultadoAdministrativo(contenido=contenido, repetida=False)
    except IntegrityError as exc:
        db.rollback()
        if not _es_colision_idempotencia(exc):
            raise
        operacion = _buscar_operacion(
            db, negocio_id=negocio_id, clave=clave, huella=huella
        )
        if operacion is None:
            raise
        venta = db.query(Venta).filter_by(
            venta_id=venta_id, negocio_id=negocio_id
        ).one_or_none()
        if venta is None:
            raise RecursoNoEncontradoError
        return _resultado_anulacion(db, operacion, venta, repetida=True)
    except Exception:
        db.rollback()
        raise


def dar_baja_producto(
    db: Session,
    *,
    producto_id: int,
    negocio_id: int,
    usuario_id: int,
    clave: str,
    motivo: str,
) -> ResultadoAdministrativo:
    clave, motivo = _normalizar(clave=clave, motivo=motivo)
    huella = _huella(tipo="baja_producto", recurso_id=producto_id, motivo=motivo)
    try:
        operacion = _buscar_operacion(
            db, negocio_id=negocio_id, clave=clave, huella=huella
        )
        if operacion is not None:
            producto = db.query(Producto).filter_by(
                producto_id=producto_id, negocio_id=negocio_id
            ).one_or_none()
            if producto is None:
                raise RecursoNoEncontradoError
            return _resultado_baja(operacion, producto, repetida=True)

        producto = (
            db.query(Producto)
            .filter_by(producto_id=producto_id, negocio_id=negocio_id)
            .with_for_update()
            .one_or_none()
        )
        if producto is None:
            raise RecursoNoEncontradoError

        operacion = _buscar_operacion(
            db, negocio_id=negocio_id, clave=clave, huella=huella
        )
        if operacion is not None:
            return _resultado_baja(operacion, producto, repetida=True)
        if not producto.activo:
            raise ProductoYaInactivoError

        fecha = ahora_utc()
        operacion = OperacionAdministrativa(
            negocio_id=negocio_id,
            tipo="baja_producto",
            idempotency_key=clave,
            solicitud_sha256=huella,
            motivo=motivo,
            usuario_id=usuario_id,
            fecha_hora=fecha,
            producto_id=producto_id,
        )
        db.add(operacion)
        producto.activo = False
        producto.dado_baja_en = fecha
        producto.dado_baja_por = usuario_id
        producto.motivo_baja = motivo
        db.flush()
        registrar_evento(
            db,
            usuario_id=usuario_id,
            negocio_id=negocio_id,
            accion="dar_baja_producto",
            recurso="producto",
            recurso_id=producto_id,
            detalle={
                "idempotency_key": clave,
                "motivo": motivo,
                "operacion_id": operacion.operacion_id,
            },
        )
        contenido = {
            "operacion": _operacion_dict(operacion),
            "producto": _producto_dict(producto),
        }
        db.commit()
        return ResultadoAdministrativo(contenido=contenido, repetida=False)
    except IntegrityError as exc:
        db.rollback()
        if not _es_colision_idempotencia(exc):
            raise
        operacion = _buscar_operacion(
            db, negocio_id=negocio_id, clave=clave, huella=huella
        )
        if operacion is None:
            raise
        producto = db.query(Producto).filter_by(
            producto_id=producto_id, negocio_id=negocio_id
        ).one_or_none()
        if producto is None:
            raise RecursoNoEncontradoError
        return _resultado_baja(operacion, producto, repetida=True)
    except Exception:
        db.rollback()
        raise
