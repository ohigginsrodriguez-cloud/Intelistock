from datetime import datetime, timedelta
from decimal import Decimal

import pandas as pd
import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from models.db_models import (
    Base,
    ImportacionVentas,
    Negocio,
    Producto,
    Venta,
    VentaDetalle,
)
from service.etl_service import limpiar_dataframe
from service.importacion_ventas_service import (
    ImportacionDuplicadaError,
    NegocioNoEncontradoError,
    registrar_importacion,
)


def test_invalid_quantity_is_rejected():
    df = pd.DataFrame(
        [{"Fecha": "2026-09-01", "Producto": "Café", "Cantidad": -3, "Precio_Unitario": 10}]
    )
    with pytest.raises(ValueError, match="filas inválidas"):
        limpiar_dataframe(df)


def test_empty_file_and_duplicate_columns_are_rejected():
    empty = pd.DataFrame(columns=["fecha", "producto", "cantidad", "precio_unitario"])
    with pytest.raises(ValueError, match="no contiene ventas"):
        limpiar_dataframe(empty)

    duplicate = pd.DataFrame(
        [["2026-09-01", "Café", 1, 2, 10]],
        columns=["Fecha", "Producto", "Cantidad", "cantidad", "Precio_Unitario"],
    )
    with pytest.raises(ValueError, match="duplicados"):
        limpiar_dataframe(duplicate)


@pytest.mark.parametrize(
    "precio",
    ["NaN", "Infinity", "-Infinity", "10.001", "100000000", "-1"],
)
def test_invalid_historical_prices_are_rejected(precio):
    df = pd.DataFrame([{
        "Fecha": "2026-09-01", "Producto": "Café", "Cantidad": 1,
        "Precio_Unitario": precio,
    }])
    with pytest.raises(ValueError, match="filas inválidas"):
        limpiar_dataframe(df)


def test_future_historical_dates_are_rejected():
    df = pd.DataFrame([{
        "Fecha": (datetime.now() + timedelta(days=1)).date().isoformat(),
        "Producto": "Café", "Cantidad": 1, "Precio_Unitario": "10.00",
    }])
    with pytest.raises(ValueError, match="filas inválidas"):
        limpiar_dataframe(df)


def test_import_uses_decimal_for_prices_and_totals():
    limpio = limpiar_dataframe(pd.DataFrame([{
        "Fecha": "2026-09-01", "Producto": "Café", "Cantidad": 3,
        "Precio_Unitario": "0.10",
    }]))
    assert limpio.iloc[0]["precio_unitario"] == Decimal("0.10")


def test_import_rejects_ticket_total_outside_numeric_precision():
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    try:
        with Session(engine) as db:
            db.add_all([
                Negocio(negocio_id=1, nombre="Demo", estado="activo"),
                Producto(
                    producto_id=1, negocio_id=1, nombre="Café",
                    precio_unitario=10, stock_actual=20,
                ),
            ])
            db.commit()
            data = limpiar_dataframe(pd.DataFrame([{
                "Fecha": "2026-09-01", "Producto": "Café",
                "Cantidad": 100000000001, "Precio_Unitario": "0.10",
            }]))

            with pytest.raises(ValueError, match="total de una venta histórica"):
                registrar_importacion(data, 1, "c" * 64, db)

            assert db.query(ImportacionVentas).count() == 0
            assert db.query(Venta).count() == 0
            assert db.query(VentaDetalle).count() == 0
    finally:
        engine.dispose()


def test_unknown_products_do_not_create_phantom_sales():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    try:
        with Session(engine) as db:
            db.add(Negocio(negocio_id=1, nombre="Demo", estado="activo"))
            db.add(
                Producto(
                    producto_id=1, negocio_id=1, nombre="Café",
                    precio_unitario=10, stock_actual=20,
                )
            )
            db.commit()

            data = pd.DataFrame([
                {"fecha": datetime(2026, 9, 1), "producto": "Desconocido", "cantidad": 2, "precio_unitario": 40},
                {"fecha": datetime(2026, 9, 1), "producto": "Café", "cantidad": 1, "precio_unitario": 10},
            ])
            result = registrar_importacion(data, 1, "a" * 64, db)
            assert result == {
                "insertadas": 1, "omitidas": 1, "ventas_creadas": 1, "importacion_id": 1,
            }
            assert db.query(Venta).count() == 1
            assert db.query(Venta).one().origen == "importacion"
            assert float(db.query(Venta).one().total) == 10
            assert db.query(Venta).one().tipo_venta == "historica"
            assert db.query(VentaDetalle).count() == 1
            registro = db.query(ImportacionVentas).one()
            assert registro.filas_insertadas == 1
            assert registro.filas_omitidas == 1
            assert db.query(Venta).one().total == Decimal("10.00")
            assert db.query(VentaDetalle).one().precio_unitario_venta == Decimal("10.00")

            with pytest.raises(ImportacionDuplicadaError):
                registrar_importacion(data, 1, "a" * 64, db)
            assert db.query(Venta).count() == 1
            assert db.query(VentaDetalle).count() == 1
            assert db.query(ImportacionVentas).count() == 1

            with pytest.raises(NegocioNoEncontradoError):
                registrar_importacion(data, 999, "a" * 64, db)
            assert db.query(ImportacionVentas).count() == 1

            sin_productos = data[data["producto"] == "Desconocido"]
            with pytest.raises(ValueError, match="productos reconocidos"):
                registrar_importacion(sin_productos, 1, "b" * 64, db)
            assert db.query(ImportacionVentas).count() == 1

            db.add(Negocio(negocio_id=2, nombre="Otro negocio", estado="activo"))
            db.add(Producto(
                negocio_id=2, nombre="Café", precio_unitario=10, stock_actual=5,
            ))
            db.commit()
            otro = registrar_importacion(data, 2, "a" * 64, db)
            assert (otro["insertadas"], otro["omitidas"]) == (1, 1)
            assert db.query(ImportacionVentas).count() == 2
    finally:
        engine.dispose()
