from datetime import date, datetime

from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from models.db_models import (
    Base,
    CalendarioOperativo,
    CoberturaHistorica,
    Negocio,
    Producto,
    Usuario,
    Venta,
    VentaDetalle,
)
from service.pipeline_service import construir_datos_entrenamiento


def _db_con_historial():
    engine = create_engine(
        "sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool
    )
    Base.metadata.create_all(engine)
    db = Session(engine)
    db.add_all([
        Negocio(negocio_id=1, nombre="Negocio"),
        Usuario(usuario_id=1, username="admin", password_hash="hash"),
        Producto(
            producto_id=1,
            negocio_id=1,
            nombre="Producto",
            precio_unitario=10,
            stock_actual=0,
        ),
        Venta(
            venta_id=1,
            negocio_id=1,
            fecha_hora=datetime(2026, 1, 2, 10),
            total=20,
        ),
        VentaDetalle(
            venta_id=1,
            producto_id=1,
            cantidad=2,
            precio_unitario_venta=10,
        ),
    ])
    db.commit()
    return db


def test_pipeline_only_densifies_dates_with_calendar_and_confirmed_coverage():
    db = _db_con_historial()
    db.add_all([
        CoberturaHistorica(
            negocio_id=1,
            fecha_desde=date(2026, 1, 1),
            fecha_hasta=date(2026, 1, 3),
            estado="confirmada",
            confirmado_por=1,
            confirmado_en=datetime(2026, 2, 1),
        ),
        CalendarioOperativo(
            negocio_id=1, fecha=date(2026, 1, 1), estado="abierto"
        ),
        CalendarioOperativo(
            negocio_id=1,
            fecha=date(2026, 1, 2),
            estado="horario_reducido",
            minutos_operativos=240,
        ),
        CalendarioOperativo(
            negocio_id=1, fecha=date(2026, 1, 3), estado="cerrado"
        ),
        CalendarioOperativo(
            negocio_id=1, fecha=date(2026, 1, 4), estado="abierto"
        ),
    ])
    db.commit()

    datos = construir_datos_entrenamiento(1, db)

    assert [
        (venta.fecha, venta.cantidad_vendida, venta.estado_operativo)
        for venta in datos.ventas
    ] == [
        (date(2026, 1, 1), 0, "abierto"),
        (date(2026, 1, 2), 2, "horario_reducido"),
    ]


def test_pipeline_does_not_use_sales_without_confirmed_coverage():
    db = _db_con_historial()
    db.add(
        CalendarioOperativo(
            negocio_id=1, fecha=date(2026, 1, 2), estado="abierto"
        )
    )
    db.commit()

    assert construir_datos_entrenamiento(1, db).ventas == []
