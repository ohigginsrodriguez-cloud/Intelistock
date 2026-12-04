from datetime import date, timedelta

import pytest

from ml.src.preprocessing import construir_dataset
from ml.src.schema import DatosEntrenamiento, VentaHistorica


def test_rolling_average_never_uses_current_sale():
    ventas = [
        VentaHistorica(
            negocio_id="1", producto_id="1",
            fecha=date(2026, 9, 1) + timedelta(days=i),
            cantidad_vendida=cantidad,
        )
        for i, cantidad in enumerate([2, 4, 100])
    ]
    df = construir_dataset(
        DatosEntrenamiento(negocio_id="1", ventas=ventas, movimientos_stock=[])
    )
    assert df["media_movil_7"].iloc[1] == 2
    assert df["media_movil_7"].iloc[2] == 3


def test_dataset_excludes_closed_days_without_imputing_stock():
    ventas = [
        VentaHistorica(
            negocio_id="1", producto_id="1", fecha=date(2026, 9, 1),
            cantidad_vendida=2, estado_operativo="sin_dato",
        ),
        VentaHistorica(
            negocio_id="1", producto_id="1", fecha=date(2026, 9, 2),
            cantidad_vendida=4, estado_operativo="cerrado",
        ),
    ]

    df = construir_dataset(
        DatosEntrenamiento(negocio_id="1", ventas=ventas, movimientos_stock=[])
    )

    assert df["fecha"].dt.date.tolist() == [date(2026, 9, 1)]
    assert "stock" not in df.columns
    assert "stock_agotado" not in df.columns
    assert df["estado_operativo"].tolist() == ["sin_dato"]


def test_legacy_negocio_abierto_maps_to_operational_status():
    venta_abierta = VentaHistorica(
        negocio_id="1", producto_id="1", fecha=date(2026, 9, 1),
        cantidad_vendida=2, negocio_abierto=True,
    )
    venta_cerrada = VentaHistorica(
        negocio_id="1", producto_id="1", fecha=date(2026, 9, 2),
        cantidad_vendida=2, negocio_abierto=False,
    )

    assert venta_abierta.estado_operativo == "abierto"
    assert venta_cerrada.estado_operativo == "cerrado"
    assert "negocio_abierto" not in venta_abierta.model_dump()


def test_legacy_negocio_abierto_rejects_ambiguous_operational_status():
    with pytest.raises(ValueError, match="pero no ambos"):
        VentaHistorica(
            negocio_id="1", producto_id="1", fecha=date(2026, 9, 1),
            cantidad_vendida=2, negocio_abierto=True, estado_operativo="abierto",
        )
