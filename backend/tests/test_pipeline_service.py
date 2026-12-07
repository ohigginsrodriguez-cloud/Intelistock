from datetime import date, datetime, timedelta

from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from ml.src.schema import ResultadoPrediccion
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
from service import pipeline_service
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


def test_pipeline_excludes_cancelled_sales_and_keeps_valid_sale_types():
    db = _db_con_historial()
    product = db.get(Producto, 1)
    product.activo = False
    product.dado_baja_en = datetime(2026, 1, 5)
    product.dado_baja_por = 1
    product.motivo_baja = "Fuera de catálogo"
    db.add_all([
        Negocio(negocio_id=2, nombre="Otro negocio"),
        Producto(
            producto_id=2,
            negocio_id=2,
            nombre="Producto ajeno",
            precio_unitario=10,
            stock_actual=0,
        ),
        Venta(
            venta_id=2,
            negocio_id=1,
            fecha_hora=datetime(2026, 1, 2, 11),
            total=30,
            tipo_venta="historica",
        ),
        VentaDetalle(
            venta_id=2,
            producto_id=1,
            cantidad=3,
            precio_unitario_venta=10,
        ),
        Venta(
            venta_id=3,
            negocio_id=1,
            fecha_hora=datetime(2026, 1, 2, 12),
            total=70,
            estado="anulada",
            anulada_en=datetime(2026, 1, 3),
            anulada_por=1,
            motivo_anulacion="Error de captura",
        ),
        VentaDetalle(
            venta_id=3,
            producto_id=1,
            cantidad=7,
            precio_unitario_venta=10,
        ),
        Venta(
            venta_id=4,
            negocio_id=2,
            fecha_hora=datetime(2026, 1, 2, 13),
            total=110,
        ),
        VentaDetalle(
            venta_id=4,
            producto_id=2,
            cantidad=11,
            precio_unitario_venta=10,
        ),
        CoberturaHistorica(
            negocio_id=1,
            fecha_desde=date(2026, 1, 2),
            fecha_hasta=date(2026, 1, 2),
            estado="confirmada",
            confirmado_por=1,
            confirmado_en=datetime(2026, 2, 1),
        ),
        CalendarioOperativo(
            negocio_id=1,
            fecha=date(2026, 1, 2),
            estado="abierto",
        ),
    ])
    db.commit()

    datos = construir_datos_entrenamiento(1, db)

    assert [
        (venta.producto_id, venta.fecha, venta.cantidad_vendida)
        for venta in datos.ventas
    ] == [("1", date(2026, 1, 2), 5)]


def test_operational_prediction_uses_only_future_open_dates(monkeypatch):
    db = _db_con_historial()
    today = date.today()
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
            negocio_id=1, fecha=date(2026, 1, 2), estado="abierto"
        ),
        CalendarioOperativo(
            negocio_id=1, fecha=today + timedelta(days=1), estado="cerrado"
        ),
        CalendarioOperativo(
            negocio_id=1, fecha=today + timedelta(days=2), estado="abierto"
        ),
        CalendarioOperativo(
            negocio_id=1,
            fecha=today + timedelta(days=4),
            estado="horario_reducido",
        ),
    ])
    db.commit()
    captured = {}

    def fake_predict(solicitud, datos, artifact_path, fechas_objetivo):
        captured["fechas"] = fechas_objetivo
        return ResultadoPrediccion(
            producto_id="1",
            horizonte_dias=15,
            unidad_horizonte=solicitud.unidad_horizonte,
            cantidad_estimada=0,
            confianza="sin_datos",
            metodo_usado="ninguno",
        )

    monkeypatch.setattr(pipeline_service, "ml_predecir", fake_predict)
    monkeypatch.setattr(
        pipeline_service, "obtener_ruta_activa", lambda *args: None
    )

    pipeline_service.predecir_producto(1, 1, "15", "operativo", db)

    assert captured["fechas"] == [
        today + timedelta(days=2),
        today + timedelta(days=4),
    ]
