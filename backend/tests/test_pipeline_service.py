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


def _db_para_diagnostico():
    db = _db_con_historial()
    hoy = date.today()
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
    ])
    db.add_all([
        CalendarioOperativo(
            negocio_id=1,
            fecha=hoy + timedelta(days=offset),
            estado="abierto",
        )
        for offset in range(1, 16)
    ])
    db.commit()
    return db


def test_validar_historico_expone_diagnostico_accionable():
    db = _db_para_diagnostico()

    estado = pipeline_service.validar_historico(1, db)

    assert estado["puede_entrenar"] is False
    assert estado["razon"]
    assert estado["advertencia"] is None
    assert estado["dias_historial"] == 1
    assert estado["productos_activos"] == 1
    assert estado["productos_entrenables"] == 1
    assert estado["minimo_productos"] == 1
    assert estado["dias_minimo"] == 30
    assert estado["dias_recomendado"] == 90
    assert estado["cobertura_confirmada"] is True
    assert estado["fechas_futuras_operativas"] == 15
    assert estado["fechas_futuras_requeridas"] == 15
    assert estado["puede_predecir_operativo"] is True
    assert any("días de historial" in motivo for motivo in estado["motivos"])


def test_validar_historico_reporta_cobertura_ausente_y_calendario_corto():
    db = _db_con_historial()

    estado = pipeline_service.validar_historico(1, db)

    assert estado["cobertura_confirmada"] is False
    assert estado["fechas_futuras_operativas"] == 0
    assert estado["puede_predecir_operativo"] is False
    assert "Confirma la cobertura histórica del negocio." in estado["motivos"]
    assert any("Faltan fechas futuras" in motivo for motivo in estado["motivos"])


def _db_para_lote():
    db = _db_para_diagnostico()
    db.add_all([
        Producto(
            producto_id=2,
            negocio_id=1,
            nombre="Producto dos",
            precio_unitario=10,
            stock_actual=4,
        ),
        Producto(
            producto_id=3,
            negocio_id=1,
            nombre="Producto sin ventas",
            precio_unitario=10,
            stock_actual=0,
        ),
        Venta(
            venta_id=2,
            negocio_id=1,
            fecha_hora=datetime(2026, 1, 2, 11),
            total=30,
        ),
        VentaDetalle(
            venta_id=2,
            producto_id=2,
            cantidad=3,
            precio_unitario_venta=10,
        ),
    ])
    db.commit()
    return db


def _resultado(producto_id: str, cantidad: float) -> ResultadoPrediccion:
    return ResultadoPrediccion(
        producto_id=producto_id,
        horizonte_dias=15,
        unidad_horizonte="calendario",
        cantidad_estimada=cantidad,
        confianza="media",
        metodo_usado="fallback_suavizado",
    )


def test_predecir_todos_usa_una_sola_carga_y_ordena_por_cantidad(monkeypatch):
    db = _db_para_lote()
    llamadas = {"datos": 0, "dataset": 0}
    original_datos = pipeline_service.construir_datos_entrenamiento
    original_dataset = pipeline_service.construir_dataset

    def contar_datos(*args, **kwargs):
        llamadas["datos"] += 1
        return original_datos(*args, **kwargs)

    def contar_dataset(*args, **kwargs):
        llamadas["dataset"] += 1
        return original_dataset(*args, **kwargs)

    def fake_predict(solicitud, ultimos_datos, artifact_path, fechas_objetivo):
        cantidad = {"1": 5.0, "2": 20.0}[solicitud.producto_id]
        return _resultado(solicitud.producto_id, cantidad)

    monkeypatch.setattr(
        pipeline_service, "construir_datos_entrenamiento", contar_datos
    )
    monkeypatch.setattr(pipeline_service, "construir_dataset", contar_dataset)
    monkeypatch.setattr(pipeline_service, "ml_predecir", fake_predict)
    monkeypatch.setattr(pipeline_service, "obtener_rutas_activas", lambda *a: {})

    respuesta = pipeline_service.predecir_todos(1, "15", "calendario", 50, db)

    assert llamadas == {"datos": 1, "dataset": 1}
    assert respuesta["total"] == 3
    assert respuesta["omitidos"] == 0
    assert respuesta["limit"] == 50
    assert [fila["producto_id"] for fila in respuesta["resultados"]] == [2, 1, 3]
    sin_datos = respuesta["resultados"][-1]
    assert sin_datos["estado"] == "sin_datos"
    assert sin_datos["motivo"]


def test_predecir_todos_aplica_limite_y_reporta_omitidos(monkeypatch):
    db = _db_para_lote()
    monkeypatch.setattr(
        pipeline_service,
        "ml_predecir",
        lambda solicitud, *a, **k: _resultado(solicitud.producto_id, 1.0),
    )
    monkeypatch.setattr(pipeline_service, "obtener_rutas_activas", lambda *a: {})

    respuesta = pipeline_service.predecir_todos(1, "15", "calendario", 2, db)

    assert respuesta["total"] == 3
    assert respuesta["omitidos"] == 1
    assert respuesta["limit"] == 2
    assert len(respuesta["resultados"]) == 2


def test_predecir_todos_aisla_error_de_un_producto(monkeypatch):
    db = _db_para_lote()

    def fake_predict(solicitud, *a, **k):
        if solicitud.producto_id == "1":
            raise RuntimeError("fallo aislado")
        return _resultado(solicitud.producto_id, 2.0)

    monkeypatch.setattr(pipeline_service, "ml_predecir", fake_predict)
    monkeypatch.setattr(pipeline_service, "obtener_rutas_activas", lambda *a: {})

    respuesta = pipeline_service.predecir_todos(1, "15", "calendario", 50, db)

    errores = [
        fila for fila in respuesta["resultados"] if fila["estado"] == "error"
    ]
    assert len(errores) == 1
    assert errores[0]["producto_id"] == 1
    assert errores[0]["motivo"]


def test_predecir_todos_registra_log_del_error_aislado(monkeypatch, caplog):
    db = _db_para_lote()

    def fake_predict(solicitud, *a, **k):
        if solicitud.producto_id == "1":
            raise RuntimeError("fallo registrado")
        return _resultado(solicitud.producto_id, 2.0)

    monkeypatch.setattr(pipeline_service, "ml_predecir", fake_predict)
    monkeypatch.setattr(pipeline_service, "obtener_rutas_activas", lambda *a: {})

    with caplog.at_level("ERROR", logger="service.pipeline_service"):
        respuesta = pipeline_service.predecir_todos(1, "15", "calendario", 50, db)

    assert respuesta["total"] == 3
    assert any(
        "Fallo al predecir producto 1 del negocio 1" in registro.message
        for registro in caplog.records
    )
