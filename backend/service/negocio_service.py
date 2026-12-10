"""Casos de uso de negocio, cobertura histórica y calendario operativo."""

from datetime import date

from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from core.clock import ahora_utc
from models.db_models import (
    CalendarioOperativo,
    CoberturaHistorica,
    Membresia,
    Negocio,
    Producto,
    Venta,
)
from models.schemas import (
    CalendarioOperativoUpsert,
    CoberturaHistoricaConfirmacion,
    SuscripcionUpdate,
)
from security.permissions import suscripcion_habilitada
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


def _conteos_negocios(db: Session) -> dict[str, dict[int, int]]:
    def agrupar(consulta) -> dict[int, int]:
        return {negocio_id: total for negocio_id, total in consulta.all()}

    return {
        "productos": agrupar(
            db.query(Producto.negocio_id, func.count(Producto.producto_id))
            .filter(Producto.activo.is_(True))
            .group_by(Producto.negocio_id)
        ),
        "usuarios": agrupar(
            db.query(Membresia.negocio_id, func.count(Membresia.membresia_id))
            .group_by(Membresia.negocio_id)
        ),
        "ventas": agrupar(
            db.query(Venta.negocio_id, func.count(Venta.venta_id))
            .filter(Venta.estado == "vigente")
            .group_by(Venta.negocio_id)
        ),
    }


def _suscripcion_de_negocio(negocio: Negocio, conteos: dict) -> dict:
    return {
        "negocio_id": negocio.negocio_id,
        "nombre": negocio.nombre,
        "estado": negocio.estado,
        "estado_suscripcion": negocio.estado_suscripcion,
        "suscripcion_vence_el": negocio.suscripcion_vence_el,
        "acceso_habilitado": suscripcion_habilitada(
            negocio.estado_suscripcion, negocio.suscripcion_vence_el
        ),
        "total_productos": conteos["productos"].get(negocio.negocio_id, 0),
        "total_usuarios": conteos["usuarios"].get(negocio.negocio_id, 0),
        "total_ventas": conteos["ventas"].get(negocio.negocio_id, 0),
    }


def actualizar_suscripcion(
    db: Session,
    negocio_id: int,
    datos: SuscripcionUpdate,
    usuario_id: int,
) -> dict:
    negocio = (
        db.query(Negocio)
        .filter(Negocio.negocio_id == negocio_id)
        .with_for_update()
        .first()
    )
    if negocio is None:
        raise NegocioNoEncontradoError

    anterior = {
        "estado_suscripcion": negocio.estado_suscripcion,
        "suscripcion_vence_el": (
            negocio.suscripcion_vence_el.isoformat()
            if negocio.suscripcion_vence_el
            else None
        ),
    }
    if "estado_suscripcion" in datos.model_fields_set:
        negocio.estado_suscripcion = datos.estado_suscripcion.value
    if "suscripcion_vence_el" in datos.model_fields_set:
        negocio.suscripcion_vence_el = datos.suscripcion_vence_el

    registrar_evento(
        db,
        usuario_id=usuario_id,
        negocio_id=negocio_id,
        accion="actualizar_suscripcion",
        recurso="negocio",
        recurso_id=negocio_id,
        detalle={
            "anterior": anterior,
            "nuevo": {
                "estado_suscripcion": negocio.estado_suscripcion,
                "suscripcion_vence_el": (
                    negocio.suscripcion_vence_el.isoformat()
                    if negocio.suscripcion_vence_el
                    else None
                ),
            },
        },
    )
    db.commit()
    db.refresh(negocio)
    conteos = _conteos_negocios(db)
    return _suscripcion_de_negocio(negocio, conteos)


def actualizar_negocio(
    db: Session, negocio_id: int, datos, usuario_id: int
) -> Negocio:
    negocio = db.query(Negocio).filter_by(negocio_id=negocio_id).with_for_update().first()
    if negocio is None:
        raise NegocioNoEncontradoError
    anterior = negocio.nombre
    negocio.nombre = datos.nombre
    registrar_evento(
        db, usuario_id=usuario_id, negocio_id=negocio_id,
        accion="actualizar_negocio", recurso="negocio", recurso_id=negocio_id,
        detalle={"campos": ["nombre"], "nombre_anterior": anterior},
    )
    db.commit()
    db.refresh(negocio)
    return negocio


def obtener_negocio(db: Session, negocio_id: int) -> Negocio | None:
    return db.query(Negocio).filter(Negocio.negocio_id == negocio_id).first()
