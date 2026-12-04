from datetime import date, timedelta

import pytest

from ml.src.preprocessing import construir_dataset, puede_entrenar
from ml.src.schema import DatosEntrenamiento, VentaHistorica


def test_rolling_average_never_uses_current_sale():
    ventas = [
        VentaHistorica(
            negocio_id="1", producto_id="1",
            fecha=date(2026, 9, 1) + timedelta(days=i),
            cantidad_vendida=cantidad, estado_operativo="abierto",
        )
        for i, cantidad in enumerate([2, 4, 100])
    ]
    df = construir_dataset(
        DatosEntrenamiento(negocio_id="1", ventas=ventas)
    )
    assert df["media_movil_7"].iloc[1] == 2
    assert df["media_movil_7"].iloc[2] == 3


def test_dataset_excludes_days_without_explicit_operational_status():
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
        DatosEntrenamiento(negocio_id="1", ventas=ventas)
    )

    assert df.empty
    assert "stock" not in df.columns
    assert "stock_agotado" not in df.columns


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


def test_training_requires_observed_operational_days_not_calendar_span():
    datos = DatosEntrenamiento(
        negocio_id="1",
        ventas=[
            VentaHistorica(
                negocio_id="1",
                producto_id="1",
                fecha=date(2026, 1, 1),
                cantidad_vendida=2,
                estado_operativo="abierto",
            ),
            VentaHistorica(
                negocio_id="1",
                producto_id="1",
                fecha=date(2026, 3, 1),
                cantidad_vendida=2,
                estado_operativo="abierto",
            ),
        ],
    )

    resultado = puede_entrenar(datos)

    assert resultado["puede_entrenar"] is False
    assert resultado["dias_historial"] == 2


def test_training_threshold_is_measured_per_product():
    ventas = [
        VentaHistorica(
            negocio_id="1",
            producto_id=producto,
            fecha=date(2026, 1, 1) + timedelta(days=dia),
            cantidad_vendida=1,
            estado_operativo="abierto",
        )
        for producto in ("1", "2")
        for dia in range(15)
    ]

    resultado = puede_entrenar(
        DatosEntrenamiento(negocio_id="1", ventas=ventas)
    )

    assert resultado["puede_entrenar"] is False
    assert resultado["dias_historial"] == 15
