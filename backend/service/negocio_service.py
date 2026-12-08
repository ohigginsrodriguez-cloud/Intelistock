"""Casos de uso de negocio, cobertura histórica y calendario operativo."""

from datetime import date

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from core.clock import ahora_utc
from models.db_models import (
    CalendarioOperativo,
    CoberturaHistorica,
    Negocio,
    Producto,
    Venta,
)
from models.schemas import (
    CalendarioOperativoUpsert,
    CoberturaHistoricaConfirmacion,
)
from service.auditoria_service import registrar_evento


class NegocioNoEncontradoError(Exception):
    """El negocio indicado no existe."""


class FechaOperativaNoGuardadaError(Exception):
    """No se pudo resolver la escritura concurrente de una fecha operativa."""


def listar_cobertura(db: Session, negocio_id: int) -> list[CoberturaHistorica]:
    return (
        db.query(CoberturaHistorica)
        .filter_by(negocio_id=negocio_id)
        .order_by(
            CoberturaHistorica.fecha_desde,
            CoberturaHistorica.fecha_hasta,
            CoberturaHistorica.cobertura_id,
        )
        .all()
    )


def confirmar_cobertura(
    db: Session,
    negocio_id: int,
    datos: CoberturaHistoricaConfirmacion,
    usuario_id: int,
) -> CoberturaHistorica:
    if not db.get(Negocio, negocio_id):
        raise NegocioNoEncontradoError

    cobertura = CoberturaHistorica(
        negocio_id=negocio_id,
        fecha_desde=datos.fecha_desde,
        fecha_hasta=datos.fecha_hasta,
        estado="confirmada",
        confirmado_por=usuario_id,
        confirmado_en=ahora_utc(),
    )
    db.add(cobertura)
    db.flush()
    registrar_evento(
        db,
        usuario_id=usuario_id,
        negocio_id=negocio_id,
        accion="confirmar_cobertura_historica",
        recurso="cobertura_historica",
        recurso_id=cobertura.cobertura_id,
        detalle={
            "fecha_desde": datos.fecha_desde.isoformat(),
            "fecha_hasta": datos.fecha_hasta.isoformat(),
            "estado": cobertura.estado,
        },
    )
    db.commit()
    db.refresh(cobertura)
    return cobertura


def listar_calendario(
    db: Session,
    negocio_id: int,
    fecha_desde: date | None = None,
    fecha_hasta: date | None = None,
) -> list[CalendarioOperativo]:
    consulta = db.query(CalendarioOperativo).filter_by(negocio_id=negocio_id)
    if fecha_desde:
        consulta = consulta.filter(CalendarioOperativo.fecha >= fecha_desde)
    if fecha_hasta:
        consulta = consulta.filter(CalendarioOperativo.fecha <= fecha_hasta)
    return consulta.order_by(CalendarioOperativo.fecha).all()


def guardar_fecha_operativa(
    db: Session,
    negocio_id: int,
    fecha: date,
    datos: CalendarioOperativoUpsert,
    usuario_id: int,
) -> CalendarioOperativo:
    if not db.get(Negocio, negocio_id):
        raise NegocioNoEncontradoError

    registro = db.query(CalendarioOperativo).filter_by(
        negocio_id=negocio_id, fecha=fecha
    ).first()
    creado = registro is None
    if creado:
        registro = CalendarioOperativo(negocio_id=negocio_id, fecha=fecha)
        db.add(registro)
    registro.estado = datos.estado.value
    registro.minutos_operativos = datos.minutos_operativos
    try:
        db.flush()
    except IntegrityError:
        # Otra transacción insertó la misma fecha tras la consulta inicial.
        db.rollback()
        registro = db.query(CalendarioOperativo).filter_by(
            negocio_id=negocio_id, fecha=fecha
        ).first()
        if registro is None:
            raise FechaOperativaNoGuardadaError
        creado = False
        registro.estado = datos.estado.value
        registro.minutos_operativos = datos.minutos_operativos
        db.flush()
    registrar_evento(
        db,
        usuario_id=usuario_id,
        negocio_id=negocio_id,
        accion=(
            "registrar_calendario_operativo"
            if creado
            else "actualizar_calendario_operativo"
        ),
        recurso="calendario_operativo",
        recurso_id=registro.calendario_operativo_id,
        detalle={"fecha": fecha.isoformat(), "estado": registro.estado},
    )
    db.commit()
    db.refresh(registro)
    return registro


def obtener_negocio(db: Session, negocio_id: int) -> Negocio | None:
    return db.query(Negocio).filter(Negocio.negocio_id == negocio_id).first()


def resumen_negocio(db: Session, negocio_id: int) -> dict | None:
    negocio = obtener_negocio(db, negocio_id)
    if not negocio:
        return None

    total_productos = (
        db.query(func.count(Producto.producto_id))
        .filter(Producto.negocio_id == negocio_id, Producto.activo.is_(True))
        .scalar()
    )
    total_categorias = (
        db.query(func.count(func.distinct(Producto.categoria_id)))
        .filter(Producto.negocio_id == negocio_id, Producto.activo.is_(True))
        .scalar()
    )
    total_ventas = (
        db.query(func.count(Venta.venta_id))
        .filter(
            Venta.negocio_id == negocio_id,
            Venta.estado == "vigente",
        )
        .scalar()
    )
    ingresos_totales = (
        db.query(func.coalesce(func.sum(Venta.total), 0))
        .filter(
            Venta.negocio_id == negocio_id,
            Venta.estado == "vigente",
        )
        .scalar()
    )

    return {
        "negocio": {
            "negocio_id": negocio.negocio_id,
            "nombre": negocio.nombre,
            "rfc": negocio.rfc,
            "estado": negocio.estado,
        },
        "total_productos": total_productos or 0,
        "total_categorias": total_categorias or 0,
        "total_ventas": total_ventas or 0,
        "ingresos_totales": float(ingresos_totales or 0),
    }
