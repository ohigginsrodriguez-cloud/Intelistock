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
)
from service.auditoria_service import registrar_evento


class ProductoInventarioNoEncontradoError(Exception):
    """El producto no existe en el negocio indicado."""


class ProductoInactivoError(Exception):
    """Una entrada no se puede aplicar a un producto inactivo."""


class SaldoSinCambiosError(Exception):
    """El ajuste solicitado no cambia el saldo."""


class SolicitudInventarioDistintaError(Exception):
    """La clave ya se utilizó con otro contenido."""


class ValorInventarioInvalidoError(ValueError):
    """La cantidad o el saldo objetivo no cumplen el dominio."""


@dataclass(frozen=True)
class ResultadoInventario:
    contenido: dict
    repetida: bool


def _normalizar_clave(clave: str) -> str:
    return str(UUID(clave))


def _huella(*, tipo: str, producto_id: int, valor: int, motivo: str) -> str:
    contenido = {
        "motivo": motivo,
        "producto_id": producto_id,
        "tipo": tipo,
        "valor": valor,
    }
    return sha256(
        json.dumps(contenido, separators=(",", ":"), sort_keys=True).encode()
    ).hexdigest()


def _resultado(
    operacion: OperacionAdministrativa,
    movimiento: InventarioMovimiento,
    *,
    repetida: bool,
) -> ResultadoInventario:
    return ResultadoInventario(
        contenido={
            "operacion_id": operacion.operacion_id,
            "movimiento_id": movimiento.movimiento_id,
            "producto_id": operacion.producto_id,
            "saldo_anterior": movimiento.saldo_anterior,
            "saldo_resultante": movimiento.saldo_resultante,
            "tipo": operacion.tipo,
            "cantidad": movimiento.cantidad,
            "fecha_hora": operacion.fecha_hora,
            "idempotency_key": operacion.idempotency_key,
            "motivo": operacion.motivo,
        },
        repetida=repetida,
    )


def _buscar_repetida(
    db: Session,
    *,
    negocio_id: int,
    clave: str,
    huella: str,
) -> ResultadoInventario | None:
    operacion = db.query(OperacionAdministrativa).filter_by(
        negocio_id=negocio_id,
        idempotency_key=clave,
    ).first()
    if operacion is None:
        return None
    if operacion.solicitud_sha256 != huella:
        raise SolicitudInventarioDistintaError
    movimiento = db.query(InventarioMovimiento).filter_by(
        operacion_id=operacion.operacion_id
    ).one()
    return _resultado(operacion, movimiento, repetida=True)


def _es_colision_de_idempotencia(exc: IntegrityError) -> bool:
    diagnostico = getattr(getattr(exc, "orig", None), "diag", None)
    if (
        getattr(diagnostico, "constraint_name", None)
        == "uq_operaciones_administrativas_negocio_clave"
    ):
        return True
    mensaje = str(getattr(exc, "orig", exc))
    return (
        "operaciones_administrativas.negocio_id, "
        "operaciones_administrativas.idempotency_key"
    ) in mensaje


def _registrar(
    db: Session,
    *,
    producto_id: int,
    negocio_id: int,
    usuario_id: int,
    clave: str,
    tipo: str,
    valor: int,
    motivo: str,
) -> ResultadoInventario:
    clave = _normalizar_clave(clave)
    motivo = motivo.strip()
    if not motivo or len(motivo) > 500:
        raise ValueError("Motivo no válido")
    huella = _huella(
        tipo=tipo,
        producto_id=producto_id,
        valor=valor,
        motivo=motivo,
    )
    try:
        repetida = _buscar_repetida(
            db, negocio_id=negocio_id, clave=clave, huella=huella
        )
        if repetida is not None:
            return repetida

        producto = (
            db.query(Producto)
            .filter_by(producto_id=producto_id, negocio_id=negocio_id)
            .with_for_update()
            .one_or_none()
        )
        if producto is None:
            raise ProductoInventarioNoEncontradoError

        # Otra solicitud pudo completar mientras se esperaba el producto.
        repetida = _buscar_repetida(
            db, negocio_id=negocio_id, clave=clave, huella=huella
        )
        if repetida is not None:
            return repetida

        saldo_anterior = producto.stock_actual
        if tipo == "entrada":
            if not producto.activo:
                raise ProductoInactivoError
            saldo_resultante = saldo_anterior + valor
            cantidad = valor
        else:
            saldo_resultante = valor
            if saldo_resultante == saldo_anterior:
                raise SaldoSinCambiosError
            cantidad = abs(saldo_resultante - saldo_anterior)

        fecha = ahora_utc()
        operacion = OperacionAdministrativa(
            negocio_id=negocio_id,
            tipo=tipo,
            idempotency_key=clave,
            solicitud_sha256=huella,
            motivo=motivo,
            usuario_id=usuario_id,
            fecha_hora=fecha,
            producto_id=producto_id,
        )
        db.add(operacion)
        db.flush()
        movimiento = InventarioMovimiento(
            producto_id=producto_id,
            tipo_movimiento=tipo,
            cantidad=cantidad,
            fecha_hora=fecha,
            operacion_id=operacion.operacion_id,
            saldo_anterior=saldo_anterior,
            saldo_resultante=saldo_resultante,
        )
        db.add(movimiento)
        producto.stock_actual = saldo_resultante
        db.flush()
        registrar_evento(
            db,
            usuario_id=usuario_id,
            negocio_id=negocio_id,
            accion=f"registrar_{tipo}_inventario",
            recurso="operacion_administrativa",
            recurso_id=operacion.operacion_id,
            detalle={
                "idempotency_key": clave,
                "producto_id": producto_id,
                "motivo": motivo,
                "saldo_anterior": saldo_anterior,
                "saldo_resultante": saldo_resultante,
            },
        )
        db.commit()
        return _resultado(operacion, movimiento, repetida=False)
    except IntegrityError as exc:
        db.rollback()
        if not _es_colision_de_idempotencia(exc):
            raise
        repetida = _buscar_repetida(
            db, negocio_id=negocio_id, clave=clave, huella=huella
        )
        if repetida is None:
            raise
        return repetida
    except Exception:
        db.rollback()
        raise


def registrar_entrada(
    db: Session,
    *,
    producto_id: int,
    negocio_id: int,
    usuario_id: int,
    clave: str,
    cantidad: int,
    motivo: str,
) -> ResultadoInventario:
    if type(cantidad) is not int or cantidad <= 0:
        raise ValorInventarioInvalidoError(
            "La cantidad de entrada debe ser un entero positivo"
        )
    return _registrar(
        db,
        producto_id=producto_id,
        negocio_id=negocio_id,
        usuario_id=usuario_id,
        clave=clave,
        tipo="entrada",
        valor=cantidad,
        motivo=motivo,
    )


def registrar_ajuste(
    db: Session,
    *,
    producto_id: int,
    negocio_id: int,
    usuario_id: int,
    clave: str,
    saldo_objetivo: int,
    motivo: str,
) -> ResultadoInventario:
    if type(saldo_objetivo) is not int or saldo_objetivo < 0:
        raise ValorInventarioInvalidoError(
            "El saldo objetivo debe ser un entero mayor o igual a cero"
        )
    return _registrar(
        db,
        producto_id=producto_id,
        negocio_id=negocio_id,
        usuario_id=usuario_id,
        clave=clave,
        tipo="ajuste",
        valor=saldo_objetivo,
        motivo=motivo,
    )


def listar_movimientos(
    db: Session, producto_id: int, limit: int = 50, offset: int = 0
) -> list[InventarioMovimiento]:
    return (
        db.query(InventarioMovimiento)
        .filter(InventarioMovimiento.producto_id == producto_id)
        .order_by(
            InventarioMovimiento.fecha_hora.desc(),
            InventarioMovimiento.movimiento_id.desc(),
        )
        .offset(offset)
        .limit(limit)
        .all()
    )
