"""Calendario efectivo del negocio: única fuente de verdad para operar y predecir.

Precedencia para cada fecha:

1. Excepción explícita (fila en ``calendario_operativo``).
2. Versión del horario semanal vigente en esa fecha (la más reciente con
   ``vigente_desde <= fecha``).
3. ``sin_configurar``: no se asume que el negocio abrió.

Las versiones de horario solo pueden entrar en vigor desde hoy (fecha local del
negocio) en adelante; así un cambio de horario no reescribe el pasado. Las
correcciones históricas se registran como excepciones.
"""

from bisect import bisect_right
from dataclasses import dataclass
from datetime import date, timedelta

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from core.clock import ahora_utc
from core.tiempo import fecha_local_de_venta, filtro_fecha_local
from models.db_models import (
    CalendarioOperativo,
    CoberturaHistorica,
    HorarioSemanalDia,
    HorarioSemanalVersion,
    Negocio,
    Venta,
    VentaDetalle,
)
from security.permissions import hoy_negocio
from service.auditoria_service import registrar_evento

ESTADOS_OPERATIVOS = ("abierto", "horario_reducido")
RANGO_MAXIMO_DIAS = 400


class NegocioNoEncontradoError(Exception):
    """El negocio indicado no existe."""


class VigenciaPasadaError(Exception):
    """Un horario no puede entrar en vigor antes de hoy."""


class RangoInvalidoError(ValueError):
    """Rango de fechas invertido o demasiado amplio."""


class ExcepcionNoEncontradaError(Exception):
    """No existe una excepción para la fecha indicada."""


@dataclass(frozen=True)
class DiaEfectivo:
    fecha: date
    estado: str  # abierto | cerrado | horario_reducido | sin_dato | sin_configurar
    minutos_operativos: int | None
    origen: str  # excepcion | horario | sin_configurar

    @property
    def operativo(self) -> bool:
        return self.estado in ESTADOS_OPERATIVOS

    def como_dict(self) -> dict:
        return {
            "fecha": self.fecha,
            "estado": self.estado,
            "minutos_operativos": self.minutos_operativos,
            "origen": self.origen,
        }


def validar_rango(desde: date, hasta: date, maximo: int = RANGO_MAXIMO_DIAS) -> None:
    if desde > hasta:
        raise RangoInvalidoError("La fecha inicial no puede ser posterior a la final")
    if (hasta - desde).days >= maximo:
        raise RangoInvalidoError(f"El rango no puede exceder {maximo} días")


def _versiones(db: Session, negocio_id: int, hasta: date) -> list[HorarioSemanalVersion]:
    return (
        db.query(HorarioSemanalVersion)
        .filter(
            HorarioSemanalVersion.negocio_id == negocio_id,
            HorarioSemanalVersion.vigente_desde <= hasta,
        )
        .order_by(HorarioSemanalVersion.vigente_desde)
        .all()
    )


def resolver_calendario(
    db: Session, negocio_id: int, desde: date, hasta: date
) -> list[DiaEfectivo]:
    """Resuelve cada fecha del rango sin límite de tamaño (uso interno)."""
    if desde > hasta:
        return []
    excepciones = {
        registro.fecha: registro
        for registro in db.query(CalendarioOperativo).filter(
            CalendarioOperativo.negocio_id == negocio_id,
            CalendarioOperativo.fecha >= desde,
            CalendarioOperativo.fecha <= hasta,
        )
    }
    versiones = _versiones(db, negocio_id, hasta)
    inicios = [version.vigente_desde for version in versiones]
    dias_por_version = [
        {dia.dia_semana: dia for dia in version.dias} for version in versiones
    ]

    resultado = []
    fecha = desde
    while fecha <= hasta:
        excepcion = excepciones.get(fecha)
        if excepcion is not None:
            resultado.append(DiaEfectivo(
                fecha, excepcion.estado, excepcion.minutos_operativos, "excepcion"
            ))
        else:
            indice = bisect_right(inicios, fecha) - 1
            dia = dias_por_version[indice].get(fecha.isoweekday()) if indice >= 0 else None
            if dia is None:
                resultado.append(DiaEfectivo(fecha, "sin_configurar", None, "sin_configurar"))
            else:
                resultado.append(DiaEfectivo(
                    fecha, dia.estado, dia.minutos_operativos, "horario"
                ))
        fecha += timedelta(days=1)
    return resultado


def fechas_operativas(
    db: Session, negocio_id: int, desde: date, hasta: date
) -> list[DiaEfectivo]:
    return [
        dia for dia in resolver_calendario(db, negocio_id, desde, hasta) if dia.operativo
    ]


def listar_versiones(db: Session, negocio_id: int) -> list[HorarioSemanalVersion]:
    return (
        db.query(HorarioSemanalVersion)
        .filter_by(negocio_id=negocio_id)
        .order_by(HorarioSemanalVersion.vigente_desde.desc())
        .all()
    )


def version_vigente(
    db: Session, negocio_id: int, fecha: date | None = None
) -> HorarioSemanalVersion | None:
    fecha = fecha or hoy_negocio()
    return (
        db.query(HorarioSemanalVersion)
        .filter(
            HorarioSemanalVersion.negocio_id == negocio_id,
            HorarioSemanalVersion.vigente_desde <= fecha,
        )
        .order_by(HorarioSemanalVersion.vigente_desde.desc())
        .first()
    )


def guardar_horario(
    db: Session,
    negocio_id: int,
    vigente_desde: date,
    dias: list[dict],
    usuario_id: int,
) -> HorarioSemanalVersion:
    """Crea (o reemplaza, si aún no inicia) la versión con esa vigencia."""
    if db.get(Negocio, negocio_id) is None:
        raise NegocioNoEncontradoError
    if vigente_desde < hoy_negocio():
        raise VigenciaPasadaError
    try:
        version = db.query(HorarioSemanalVersion).filter_by(
            negocio_id=negocio_id, vigente_desde=vigente_desde
        ).with_for_update().one_or_none()
        reemplazada = version is not None
        if version is None:
            version = HorarioSemanalVersion(
                negocio_id=negocio_id, vigente_desde=vigente_desde,
                creado_por=usuario_id, creado_en=ahora_utc(),
            )
            db.add(version)
        else:
            version.dias.clear()
            version.creado_por = usuario_id
            version.creado_en = ahora_utc()
            db.flush()
        for dia in dias:
            version.dias.append(HorarioSemanalDia(
                dia_semana=dia["dia_semana"],
                estado=dia["estado"],
                minutos_operativos=(
                    None if dia["estado"] == "cerrado" else dia.get("minutos_operativos")
                ),
            ))
        db.flush()
        registrar_evento(
            db, usuario_id=usuario_id, negocio_id=negocio_id,
            accion="reemplazar_horario_semanal" if reemplazada else "guardar_horario_semanal",
            recurso="horario_semanal", recurso_id=version.horario_id,
            detalle={
                "vigente_desde": vigente_desde.isoformat(),
                "dias": {str(d["dia_semana"]): d["estado"] for d in dias},
            },
        )
        db.commit()
        db.refresh(version)
        return version
    except IntegrityError:
        db.rollback()
        raise
    except Exception:
        db.rollback()
        raise


def eliminar_excepcion(
    db: Session, negocio_id: int, fecha: date, usuario_id: int
) -> None:
    registro = db.query(CalendarioOperativo).filter_by(
        negocio_id=negocio_id, fecha=fecha
    ).with_for_update().one_or_none()
    if registro is None:
        raise ExcepcionNoEncontradaError
    registrar_evento(
        db, usuario_id=usuario_id, negocio_id=negocio_id,
        accion="eliminar_excepcion_calendario", recurso="calendario_operativo",
        recurso_id=registro.calendario_operativo_id,
        detalle={"fecha": fecha.isoformat(), "estado": registro.estado},
    )
    db.delete(registro)
    db.commit()


def excepciones_redundantes(db: Session, negocio_id: int) -> list[CalendarioOperativo]:
    """Fechas futuras registradas que coinciden exactamente con el horario vigente.

    Suelen provenir del lote semanal anterior, que materializaba cada fecha.
    Las fechas pasadas nunca se consideran: conservan la verdad histórica.
    """
    desde = hoy_negocio() + timedelta(days=1)
    registros = db.query(CalendarioOperativo).filter(
        CalendarioOperativo.negocio_id == negocio_id,
        CalendarioOperativo.fecha >= desde,
    ).order_by(CalendarioOperativo.fecha).all()
    if not registros:
        return []
    versiones = _versiones(db, negocio_id, registros[-1].fecha)
    inicios = [version.vigente_desde for version in versiones]
    redundantes = []
    for registro in registros:
        indice = bisect_right(inicios, registro.fecha) - 1
        if indice < 0:
            continue
        dia = {d.dia_semana: d for d in versiones[indice].dias}.get(registro.fecha.isoweekday())
        if (
            dia is not None
            and dia.estado == registro.estado
            and (registro.minutos_operativos or None) == (dia.minutos_operativos or None)
        ):
            redundantes.append(registro)
    return redundantes


def simplificar_excepciones(db: Session, negocio_id: int, usuario_id: int) -> int:
    redundantes = excepciones_redundantes(db, negocio_id)
    for registro in redundantes:
        db.delete(registro)
    if redundantes:
        registrar_evento(
            db, usuario_id=usuario_id, negocio_id=negocio_id,
            accion="simplificar_excepciones_calendario", recurso="calendario_operativo",
            detalle={
                "eliminadas": len(redundantes),
                "desde": redundantes[0].fecha.isoformat(),
                "hasta": redundantes[-1].fecha.isoformat(),
            },
        )
    db.commit()
    return len(redundantes)


# --- Calidad de datos ----------------------------------------------------


def _coberturas(db: Session, negocio_id: int) -> list[tuple[date, date]]:
    return [
        (cobertura.fecha_desde, cobertura.fecha_hasta)
        for cobertura in db.query(CoberturaHistorica).filter(
            CoberturaHistorica.negocio_id == negocio_id,
            CoberturaHistorica.estado == "confirmada",
        )
    ]


def _cubierta(fecha: date, coberturas: list[tuple[date, date]]) -> bool:
    return any(desde <= fecha <= hasta for desde, hasta in coberturas)


def clasificar_dias(
    db: Session, negocio_id: int, desde: date, hasta: date
) -> dict:
    """Clasifica cada día para explicar qué información sirve para predecir.

    - ``con_ventas``: hay ventas vigentes registradas.
    - ``cero_confirmado``: abierto, cubierto por una confirmación y sin ventas.
    - ``sin_confirmar``: abierto, sin ventas y sin confirmación: podría faltar
      información, así que no se trata como cero.
    - ``cerrado``: el calendario indica cierre.
    - ``sin_dato``: marcado explícitamente sin información.
    - ``sin_configurar``: no hay excepción ni horario para esa fecha.
    """
    calendario = resolver_calendario(db, negocio_id, desde, hasta)
    coberturas = _coberturas(db, negocio_id)
    ventas = unidades_por_fecha_local(db, negocio_id, desde, hasta)
    dias = []
    resumen: dict[str, int] = {}
    elegibles = 0
    for dia in calendario:
        cubierta = _cubierta(dia.fecha, coberturas)
        unidades = ventas.get(dia.fecha, 0)
        if dia.estado == "cerrado":
            clase = "cerrado"
        elif unidades > 0:
            clase = "con_ventas"
        elif dia.estado == "sin_dato":
            clase = "sin_dato"
        elif dia.estado == "sin_configurar":
            clase = "sin_configurar"
        elif cubierta:
            clase = "cero_confirmado"
        else:
            clase = "sin_confirmar"
        if dia.operativo and cubierta:
            elegibles += 1
        resumen[clase] = resumen.get(clase, 0) + 1
        dias.append({
            "fecha": dia.fecha,
            "clase": clase,
            "estado_calendario": dia.estado,
            "origen_calendario": dia.origen,
            "cubierta": cubierta,
            "unidades_vendidas": unidades,
        })
    return {
        "desde": desde,
        "hasta": hasta,
        "resumen": resumen,
        "dias_elegibles": elegibles,
        "dias": dias,
    }


def unidades_por_fecha_local(
    db: Session, negocio_id: int, desde: date, hasta: date
) -> dict[date, int]:
    """Unidades vendidas (ventas vigentes) agrupadas por fecha local."""
    filas = (
        db.query(Venta.fecha_hora, Venta.tipo_venta, VentaDetalle.cantidad)
        .join(VentaDetalle, VentaDetalle.venta_id == Venta.venta_id)
        .filter(
            Venta.negocio_id == negocio_id,
            Venta.estado == "vigente",
            *filtro_fecha_local(Venta.fecha_hora, Venta.tipo_venta, desde, hasta),
        )
    )
    resultado: dict[date, int] = {}
    for fecha_hora, tipo, cantidad in filas:
        fecha = fecha_local_de_venta(fecha_hora, tipo)
        resultado[fecha] = resultado.get(fecha, 0) + int(cantidad)
    return resultado
