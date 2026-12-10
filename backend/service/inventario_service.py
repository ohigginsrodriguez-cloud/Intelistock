import json
from dataclasses import dataclass
from datetime import date, timedelta
from hashlib import sha256
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from core.clock import ahora_utc
from core.tiempo import inicio_utc_de_fecha_local
from models.db_models import (
    InventarioMovimiento,
    OperacionAdministrativa,
    Producto,
    Usuario,
    Venta,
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


def _variacion(movimiento: InventarioMovimiento) -> int | None:
    """Cambio con signo en existencias: positivo entra, negativo sale."""
    if movimiento.tipo_movimiento in ("entrada", "reversion_venta"):
        return movimiento.cantidad
    if movimiento.tipo_movimiento == "salida":
        return -movimiento.cantidad
    if movimiento.saldo_anterior is not None and movimiento.saldo_resultante is not None:
        return movimiento.saldo_resultante - movimiento.saldo_anterior
    return None


def _enriquecer(db: Session, movimientos: list[InventarioMovimiento]) -> list[dict]:
    operaciones = {
        operacion.operacion_id: operacion
        for operacion in db.query(OperacionAdministrativa).filter(
            OperacionAdministrativa.operacion_id.in_(
                {m.operacion_id for m in movimientos if m.operacion_id}
            )
        )
    } if movimientos else {}
    ventas = dict(
        db.query(Venta.venta_id, Venta.registrada_por).filter(
            Venta.venta_id.in_({m.referencia_venta_id for m in movimientos if m.referencia_venta_id})
        )
    ) if movimientos else {}
    productos = dict(
        db.query(Producto.producto_id, Producto.nombre).filter(
            Producto.producto_id.in_({m.producto_id for m in movimientos})
        )
    ) if movimientos else {}
    usuarios_ids = {o.usuario_id for o in operaciones.values()} | {
        u for u in ventas.values() if u
    }
    usuarios = dict(
        db.query(Usuario.usuario_id, Usuario.username).filter(
            Usuario.usuario_id.in_(usuarios_ids)
        )
    ) if usuarios_ids else {}
    resultado = []
    for movimiento in movimientos:
        operacion = operaciones.get(movimiento.operacion_id)
        usuario_id = (
            operacion.usuario_id if operacion
            else ventas.get(movimiento.referencia_venta_id)
        )
        resultado.append({
            "movimiento_id": movimiento.movimiento_id,
            "producto_id": movimiento.producto_id,
            "nombre_producto": productos.get(movimiento.producto_id),
            "tipo_movimiento": movimiento.tipo_movimiento,
            "cantidad": movimiento.cantidad,
            "variacion": _variacion(movimiento),
            "fecha_hora": movimiento.fecha_hora,
            "referencia_venta_id": movimiento.referencia_venta_id,
            "operacion_id": movimiento.operacion_id,
            "saldo_anterior": movimiento.saldo_anterior,
            "saldo_resultante": movimiento.saldo_resultante,
            "motivo": operacion.motivo if operacion else None,
            "usuario_id": usuario_id,
            "usuario_nombre": usuarios.get(usuario_id),
        })
    return resultado


def listar_movimientos(
    db: Session, producto_id: int, limit: int = 50, offset: int = 0
) -> list[dict]:
    movimientos = (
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
    return _enriquecer(db, movimientos)


def listar_movimientos_negocio(
    db: Session,
    negocio_id: int,
    *,
    producto_id: int | None = None,
    tipo: str | None = None,
    desde: date | None = None,
    hasta: date | None = None,
    limit: int = 50,
    offset: int = 0,
) -> tuple[list[dict], int]:
    consulta = (
        db.query(InventarioMovimiento)
        .join(Producto, Producto.producto_id == InventarioMovimiento.producto_id)
        .filter(Producto.negocio_id == negocio_id)
    )
    if producto_id is not None:
        consulta = consulta.filter(InventarioMovimiento.producto_id == producto_id)
    if tipo:
        consulta = consulta.filter(InventarioMovimiento.tipo_movimiento == tipo)
    if desde is not None:
        consulta = consulta.filter(InventarioMovimiento.fecha_hora >= inicio_utc_de_fecha_local(desde))
    if hasta is not None:
        consulta = consulta.filter(
            InventarioMovimiento.fecha_hora < inicio_utc_de_fecha_local(hasta + timedelta(days=1))
        )
    total = consulta.order_by(None).count()
    movimientos = consulta.order_by(
        InventarioMovimiento.fecha_hora.desc(), InventarioMovimiento.movimiento_id.desc()
    ).offset(offset).limit(limit).all()
    return _enriquecer(db, movimientos), total
