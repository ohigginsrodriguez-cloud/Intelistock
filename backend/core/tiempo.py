"""Conversión entre marcas UTC almacenadas y fechas locales del negocio.

El esquema guarda ``TIMESTAMP`` sin zona:

- ventas actuales, movimientos y auditoría: instante UTC (``ahora_utc``);
- ventas históricas (captura manual e importación): medianoche de la fecha
  **local** del negocio, porque solo se conoce el día.

Todo el producto opera con una sola zona (``ZONA_HORARIA_NEGOCIO``) mientras el
negocio no tenga una zona configurable; esa limitación está documentada.
"""

from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from security.permissions import ZONA_HORARIA_NEGOCIO

ZONA = ZoneInfo(ZONA_HORARIA_NEGOCIO)


def fecha_local_de_instante(instante_utc: datetime) -> date:
    return instante_utc.replace(tzinfo=timezone.utc).astimezone(ZONA).date()


def fecha_local_de_venta(fecha_hora: datetime, tipo_venta: str) -> date:
    if tipo_venta == "historica":
        return fecha_hora.date()
    return fecha_local_de_instante(fecha_hora)


def inicio_utc_de_fecha_local(fecha: date) -> datetime:
    local = datetime.combine(fecha, time.min, tzinfo=ZONA)
    return local.astimezone(timezone.utc).replace(tzinfo=None)


def rango_utc(desde: date, hasta: date) -> tuple[datetime, datetime]:
    """Instantes UTC [inicio, fin) que cubren las fechas locales indicadas."""
    return inicio_utc_de_fecha_local(desde), inicio_utc_de_fecha_local(
        hasta + timedelta(days=1)
    )


def filtro_fecha_local(columna_fecha, columna_tipo, desde: date | None, hasta: date | None):
    """Condiciones SQL para filtrar ventas por fecha local según su tipo."""
    from sqlalchemy import and_, or_

    condiciones = []
    if desde is not None:
        inicio_utc = inicio_utc_de_fecha_local(desde)
        condiciones.append(or_(
            and_(columna_tipo == "historica", columna_fecha >= datetime.combine(desde, time.min)),
            and_(columna_tipo == "actual", columna_fecha >= inicio_utc),
        ))
    if hasta is not None:
        fin_utc = inicio_utc_de_fecha_local(hasta + timedelta(days=1))
        fin_local = datetime.combine(hasta + timedelta(days=1), time.min)
        condiciones.append(or_(
            and_(columna_tipo == "historica", columna_fecha < fin_local),
            and_(columna_tipo == "actual", columna_fecha < fin_utc),
        ))
    return condiciones
