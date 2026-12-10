"""Agregados del tablero del negocio calculados en el servidor.

Reglas de cálculo (ver docs/product/BUSINESS_RULES.md):

- Ingresos: suma de ventas vigentes (actuales e históricas) por fecha local.
- Tickets y ticket promedio: solo ventas con origen ``caja`` (tickets reales).
  Los agregados diarios importados y las ventas ``legado`` no son tickets.
- Valor de inventario: existencias × precio de venta vigente. No hay costos,
  así que no se calcula costo de inventario ni utilidad.
"""

from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import case, func
from sqlalchemy.orm import Session

from core.tiempo import fecha_local_de_venta, filtro_fecha_local
from models.db_models import (
    ImportacionVentas,
    Producto,
    TrabajoEntrenamiento,
    Venta,
)
from security.permissions import hoy_negocio
from service.calendario_service import resolver_calendario, version_vigente

DIAS_SERIE = 30
MINIMO_DIAS_PREDICCION = 30


def _dinero(valor) -> str:
    return str(Decimal(valor or 0).quantize(Decimal("0.01")))


def tablero_negocio(db: Session, negocio_id: int) -> dict:
    hoy = hoy_negocio()
    inicio = hoy - timedelta(days=DIAS_SERIE - 1)

    ventas = (
        db.query(Venta.fecha_hora, Venta.tipo_venta, Venta.origen, Venta.total)
        .filter(
            Venta.negocio_id == negocio_id,
            Venta.estado == "vigente",
            *filtro_fecha_local(Venta.fecha_hora, Venta.tipo_venta, inicio, hoy),
        )
        .all()
    )
    por_dia: dict[date, Decimal] = {}
    tickets_hoy = 0
    total_hoy = Decimal(0)
    total_caja_hoy = Decimal(0)
    tickets_periodo = 0
    total_periodo = Decimal(0)
    for fecha_hora, tipo, origen, total in ventas:
        fecha = fecha_local_de_venta(fecha_hora, tipo)
        monto = Decimal(total or 0)
        por_dia[fecha] = por_dia.get(fecha, Decimal(0)) + monto
        total_periodo += monto
        if origen == "caja":
            tickets_periodo += 1
        if fecha == hoy:
            total_hoy += monto
            if origen == "caja":
                tickets_hoy += 1
                total_caja_hoy += monto

    calendario = {
        dia.fecha: dia for dia in resolver_calendario(db, negocio_id, inicio, hoy)
    }
    serie = []
    fecha = inicio
    while fecha <= hoy:
        dia = calendario[fecha]
        serie.append({
            "fecha": fecha,
            "total": _dinero(por_dia.get(fecha)),
            "con_ventas": fecha in por_dia,
            "estado_calendario": dia.estado,
        })
        fecha += timedelta(days=1)

    productos_activos, sin_stock, unidades, valor = db.query(
        func.count(Producto.producto_id),
        func.coalesce(func.sum(case((Producto.stock_actual == 0, 1), else_=0)), 0),
        func.coalesce(func.sum(Producto.stock_actual), 0),
        func.coalesce(func.sum(Producto.stock_actual * Producto.precio_unitario), 0),
    ).filter(Producto.negocio_id == negocio_id, Producto.activo.is_(True)).one()

    return {
        "fecha": hoy,
        "hoy": {
            "ventas_total": _dinero(total_hoy),
            "tickets": tickets_hoy,
            "ticket_promedio": (
                _dinero(total_caja_hoy / tickets_hoy) if tickets_hoy else None
            ),
        },
        "periodo": {
            "desde": inicio,
            "hasta": hoy,
            "ventas_total": _dinero(total_periodo),
            "tickets": tickets_periodo,
            "serie": serie,
        },
        "inventario": {
            "productos_activos": int(productos_activos or 0),
            "productos_sin_stock": int(sin_stock or 0),
            "unidades": int(unidades or 0),
            "valor_venta_potencial": _dinero(valor),
        },
        "atencion": _atencion(db, negocio_id, hoy, int(sin_stock or 0)),
    }


def _atencion(db: Session, negocio_id: int, hoy: date, sin_stock: int) -> list[dict]:
    """Solo situaciones reales y accionables; no hay umbrales de stock definidos."""
    avisos = []
    if sin_stock:
        avisos.append({
            "tipo": "sin_stock",
            "cantidad": sin_stock,
            "mensaje": (
                "1 producto activo no tiene existencias" if sin_stock == 1
                else f"{sin_stock} productos activos no tienen existencias"
            ),
        })
    if version_vigente(db, negocio_id, hoy) is None:
        avisos.append({
            "tipo": "horario_sin_configurar",
            "cantidad": None,
            "mensaje": "Configura el horario habitual del negocio",
        })
    ultimo = (
        db.query(TrabajoEntrenamiento)
        .filter_by(negocio_id=negocio_id)
        .order_by(TrabajoEntrenamiento.trabajo_id.desc())
        .first()
    )
    if ultimo is not None and ultimo.estado == "fallido":
        avisos.append({
            "tipo": "prediccion_fallida",
            "cantidad": None,
            "mensaje": "La última actualización de predicciones no se completó",
        })
    importaciones = db.query(func.count(ImportacionVentas.importacion_id)).filter(
        ImportacionVentas.negocio_id == negocio_id
    ).scalar() or 0
    ventas = db.query(func.count(Venta.venta_id)).filter(
        Venta.negocio_id == negocio_id
    ).scalar() or 0
    if importaciones == 0 and ventas == 0:
        avisos.append({
            "tipo": "sin_historial",
            "cantidad": None,
            "mensaje": "Aún no hay ventas registradas ni historial importado",
        })
    return avisos
